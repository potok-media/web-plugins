import { PLUGIN_ID, PAGE_ID } from '../constants.js';
import { mediaQuery, pageUrl, sanitizeTitle } from '../routing/mediaContext.js';
import { Button, PotokSDK, t } from '../ui/sdk.js';
import { sdkMedia } from '../search/mediaParts.js';

export function registerPlugin({ controller, renderLayout, searchService, episodeService, playbackService }) {
  PotokSDK.playback?.onPlaybackStopped?.(event => {
    if (!event?.providerId || event.providerId === PLUGIN_ID) playbackService.cancelPlayback();
  });
  // Keep the layout out of URLs and provider requests. Only reuse it for the same route.
  let pageMedia = null;
  let origin = null;
  const withMedia = (value, context) => {
    const media = sdkMedia(context) || sdkMedia(value) || sdkMedia(PotokSDK.runtime?.context);
    return media ? { ...value, media } : value;
  };
  PotokSDK.streams.registerStreamSource({
    id: PLUGIN_ID,
    name: t('manifest.sourceName'),
    supportedTypes: ['movie', 'tv'],

    async search(query, context) {
      const response = await searchService.search(withMedia(query, context));
      if (Object.keys(response.errors).length > 0) {
        PotokSDK.logging.warn('[OnlineBalancers] Some providers failed', response.errors);
      }
      return [...response.items, ...(response.unresolvedItems || [])];
    },

    getEpisodes(stream, context) {
      return episodeService.fetchEpisodes(stream, withMedia(context));
    },

    getPlaybackInfo(payload) {
      return playbackService.resolvePlayback(
        payload.stream,
        payload.episode,
        withMedia(payload.lastSource ? { ...payload.context, lastSource: payload.lastSource } : payload.context, payload),
        payload.episodes,
        payload.activeEpisodeId,
      );
    },

    refreshStreamUrl(payload) {
      return playbackService.refresh(payload);
    },
  });

  PotokSDK.registerSlotContribution({
    id: PAGE_ID,
    slotName: 'extension-page',
    render(props) {
      const query = props?.query;
      const media = sdkMedia(props) || sdkMedia(PotokSDK.runtime?.context) || pageMedia;
      const matches = media && media.titleId === query?.titleId && media.mediaId === query?.mediaId
        && (media.videoId || '') === (query?.videoId || '');
      const fromCard = origin && origin.title === query?.q && origin.titleId === query?.titleId
        && origin.mediaId === query?.mediaId;
      controller.applyRoute({ ...props, media: matches ? media : sdkMedia(props),
        cardPath: fromCard ? origin.path : undefined });
      return { label: t('manifest.name'), layout: renderLayout() };
    },
  });

  PotokSDK.registerSlotContribution({
    id: 'online-balancers-media-actions',
    slotName: 'media-actions',
    render(props) {
      const label = t('action.watch');
      return {
        label,
        layout: Button(label)
          .variant('watch-online')
          .icon('play')
          .onClick(() => {
            const input = withMedia({ ...props?.media, ...props }, props?.context);
            const context = mediaQuery(input);
            const title = sanitizeTitle(context.title || context.originalTitle);
            if (!title) {
              PotokSDK.ui.showHUD('warning', t('action.missingTitle'));
              return;
            }
            pageMedia = sdkMedia(input);
            origin = {title,titleId:pageMedia?.titleId,mediaId:pageMedia?.mediaId,path:props?.streamPage?.returnTo};
            controller.actions.prepareOnline();
            PotokSDK.ui.navigateTo(pageUrl(title, { ...context, media: pageMedia }));
          }),
      };
    },
  });
}
