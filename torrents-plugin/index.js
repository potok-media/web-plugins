import { PotokSDK } from 'potok-sdk';
import './i18n.js';
import { registerSidebarStatus } from './utils/status.js';
import { search } from './data/search.js';
import { getEpisodes } from './data/episodes.js';
import { getSeasonsMetadata, saveSeasonOverride, clearSeasonOverride, saveFileOverride, clearFileOverride, saveEpisodeBinding } from './data/overrides.js';
import { getPlaybackInfo, getPlaybackMetadata, refreshStreamUrl } from './data/playback.js';

// Torrent stream source: search → episodes → playback, plus per-season override editing. Pure data provider —
// the streams/episodes UI is native. Network/look-up logic lives in ./data, pure helpers in ./utils.
PotokSDK.streams.registerStreamSource({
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
  getPlaybackMetadata,
});

// Sidebar status service (SearchEngine / TorrentGo health) + search-source settings.
registerSidebarStatus();

// "Watch" button on the media details page → the native torrents watch route.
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
