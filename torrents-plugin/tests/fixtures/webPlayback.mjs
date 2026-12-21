// Bundle the actual Web history/player code in memory. Only the extension
// registry is replaced: the smoke test dispatches its refresh RPC to WebCore.
import {fileURLToPath} from 'node:url';
import {build} from '../../../../web/node_modules/esbuild/lib/main.js';

const src = fileURLToPath(new URL('../../../../web/src/',import.meta.url));
const bundle = await build({
  stdin:{resolveDir:src,contents:`
    export {resumeCursorFromCard, resumeContinueWatching} from './utils/continueWatchingResume';
    export {currentItemIdentity, playbackStorageKeys, canSyncPlaybackIdentity} from './utils/playbackIdentity';
    export {needsSourceRefresh, refreshSourceItem} from './hooks/sourcePlaylist';
    export {canShareCoWatchSource} from './modules/cowatch/state/coWatchSourceLifecycle';
    export {ExtensionRegistry} from './utils/extensions/ExtensionRegistry';
  `},
  alias:{'@':src},define:{
    'import.meta.env.DEV':'false',
    // Core resolves its locale files relative to the installed module.
    'import.meta.url':JSON.stringify(new URL('../../../../web/node_modules/@potok/plugin-core-web/dist/index.js',import.meta.url).href),
  },
  format:'esm',bundle:true,write:false,
  plugins:[{name:'offline-registry',setup(builder) {
    builder.onResolve({filter:/\/extensions\/ExtensionRegistry$/},()=>({path:'registry',namespace:'offline'}));
    builder.onLoad({filter:/.*/,namespace:'offline'},()=>({contents:'export const ExtensionRegistry = {};'}));
  }}],
});
export const web = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
