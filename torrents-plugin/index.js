import { PotokSDK } from 'potok-sdk';
import './i18n.js';
import { registerTorrentUI } from './ui/index.js';
import { registerSidebarStatus } from './utils/status.js';
import { search } from './data/search.js';
import { getEpisodes } from './data/episodes.js';
import { getSeasonsMetadata, saveSeasonOverride, clearSeasonOverride, saveFileOverride, clearFileOverride, saveEpisodeBinding } from './data/overrides.js';
import { getPlaybackInfo, getPlaybackMetadata, refreshStreamUrl, resumePlayback } from './data/playback.js';

const provider = {
  id: "potok-torrents",
  name: PotokSDK.i18n.t("potok-torrents:manifest.name"),
  supportedTypes: ["movie", "tv"],
  capabilities: { fileOverride: true },
  search,
  getEpisodes,
  getSeasonsMetadata,
  saveSeasonOverride,
  clearSeasonOverride,
  saveFileOverride,
  clearFileOverride,
  saveEpisodeBinding,
  getPlaybackInfo,
  refreshStreamUrl,
  resumePlayback,
  getPlaybackMetadata,
};
// A watch route can resolve as soon as the source appears, even with an
// older saved manifest that doesn't declare the extension page.
const page = registerTorrentUI(provider);
PotokSDK.streams.registerStreamSource(provider);

// Sidebar status service (SearchEngine / TorrentGo health) + search-source settings.
registerSidebarStatus();

// Older hosts do not advertise the page contract; keep their native route.
PotokSDK.registerSlotContribution({
  id: "torrents-media-actions",
  slotName: "media-actions",
  render(props) {
    const watchText = PotokSDK.i18n.t("potok-torrents:manifest.watch");
    return {
      label: watchText,
      layout: PotokSDK.ui.components.Button(watchText)
        .variant("watch-primary")
        .onClick(() => {
          if (page.open(props)) return;
          const media = props.context?.media;
          const params = new URLSearchParams();
          if (media) {
            params.set('titleId', media.titleId);
            params.set('mediaId', media.mediaId);
            if (media.videoId) params.set('videoId', media.videoId);
          }
          const suffix = params.toString();
          PotokSDK.ui.navigateTo(`/media/${props.mediaType}/${props.mediaId}/watch/potok-torrents${suffix ? `?${suffix}` : ''}`);
        })
    };
  }
});
