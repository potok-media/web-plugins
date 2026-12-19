import { providerId, sourceId, sourceQuery } from '../search/searchController.js';
import { mergeEpisodeVariants, movieEpisode } from './mergeVariants.js';
import { providerAccountEnvelope } from '../accounts/accountVault.js';
import { identifyEpisodes, releaseRows } from './mediaEpisodes.js';
import { episodeSource, groupEpisodeSource } from '../search/mediaParts.js';

/**
 * Episodes are presented to the host UNRESOLVED: items keep their provider-returned URL (when
 * the balancer hands a direct link) or an empty/pseudo one. Nothing plays a panel item without
 * routing through the plugin's play callback, and that path resolves the selected episode plus
 * a small window around it (see playbackController) — resolving the whole list here fired one
 * /api/v1/playback request per episode the moment the user merely opened the episode panel.
 *
 * @param {{
 *   client: any,
 *   translate: (key: string, values?: Record<string, unknown>) => string,
 *   accountVault?: any,
 *   concurrency?: number,
 * }} dependencies
 */
export function createEpisodeService({ client, translate, accountVault = null, concurrency = 6 }) {
  async function fetchEpisodes(stream, context) {
    const id = providerId(stream);
    const account = accountVault
      ? await Reflect.apply(Reflect.get(accountVault, 'getAccount'), accountVault, [id])
      : null;
    const response = await client.getEpisodes({
      provider: id,
      sourceId: sourceId(stream),
      query: sourceQuery(stream, context),
      ...(account ? { account: providerAccountEnvelope(id, account) } : {}),
    });
    const episodes = (response.episodes || []).map(item => {
      const audios = (item.audios || []).map(audio => ({
        id: audio.id,
        name: audio.name,
        url: audio.url || item.url || '',
        locator: audio.locator || null,
        provider: stream.provider,
        providerId: providerId(stream),
        sourceId: sourceId(stream),
        quality: stream.quality,
        query: stream.query,
      }));
      return {
        id: item.id,
        season: item.season,
        episode: item.number,
        title: item.title || translate('episodes.fallbackTitle', { number: item.number }),
        url: item.url || '',
        locator: item.locator || audios[0]?.locator || null,
        voice: item.voice || stream.voice || '',
        provider: stream.provider,
        providerId: providerId(stream),
        sourceId: sourceId(stream),
        quality: stream.quality,
        query: stream.query,
        audios,
      };
    });

    return {
      episodes: identifyEpisodes(releaseRows(episodes, stream, context), stream, context),
      episodeSource: episodeSource(stream, context),
      tmdbSeasonsCount: response.seasonsCount || 1,
    };
  }

  async function fetchGroupedEpisodes(group, context) {
    if (group.mediaType === 'movie') {
      return { episodes: identifyEpisodes([movieEpisode(group)], group, context) };
    }

    const successful = [];
    const source = groupEpisodeSource(group, context);
    const shared = (group.sharedCandidates || []).map(stream => ({
      ...stream, sharedSeasons: true, title: group.title, sourceTitle: group.title,
      originalTitle: group.originalTitle, year: group.year,
    }));
    const variants = [...group.variants, ...shared].map(stream => ({
      ...stream,
      mediaId: group.mediaId || stream.mediaId,
      episodeSource: source,
      releaseSeason: group.releaseSeason,
    }));
    for (let offset = 0; offset < variants.length; offset += concurrency) {
      const chunk = variants.slice(offset, offset + concurrency);
      const settled = await Promise.allSettled(chunk.map(stream => fetchEpisodes(stream, context)));
      settled.forEach((result, index) => {
        if (result.status === 'fulfilled' && result.value.episodes.length) {
          successful.push({ stream: chunk[index], result: result.value });
        }
      });
    }
    const episodes = mergeEpisodeVariants(successful);
    for (const row of episodes) {
      if (!row.videoId && row.season > 0 && row.episode > 0) {
        row.title = translate('episodes.fallbackTitle', { number: row.episode });
      }
    }
    return { episodes, episodeSource: source, variants: successful.map(entry => entry.stream) };
  }

  return Object.freeze({ fetchEpisodes, fetchGroupedEpisodes });
}
