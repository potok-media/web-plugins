// File IDs are opaque and local to one release. In particular, 0 is valid.
export function fileId(value) {
  if (typeof value === 'string' && value.trim()) return value;
  return Number.isSafeInteger(value) ? String(value) : null;
}

function uniqueFiles(files) {
  const ids = new Set(files.map(file => fileId(file.id)));
  return files.length > 1 && !ids.has(null) && ids.size === files.length;
}

export function supportsMove(access) {
  return access.features?.reorder === 1;
}

export function canPresentOrder(s,info) {
  // The provider may resolve a window around the current file. Reordering it
  // as though it were the full queue would desynchronise the player's Next.
  return supportsMove(s.access) && s.access.canReorder === true && uniqueFiles(s.files)
    && info.playlist.length === s.files.length
    && info.playlist.every((item,i) => fileId(item?.id) === fileId(s.files[i].id)
      && typeof item.streamUrl === 'string' && item.streamUrl.trim())
    && fileId(info.playlist[info.playlistIndex]?.id) === s.active;
}

export function reorderMode(s) {
  if (s.access.canReorder !== true || s.busy || s.editing || s.editor || !uniqueFiles(s.files)) return null;
  if (s.playing) return s.panelReorder && supportsMove(s.access) ? 'presentedEpisodes' : null;
  return supportsMove(s.access) ? 'local' : 'legacy';
}

export function movedFiles(files,payload) {
  const source = fileId(payload?.sourceId);
  const target = fileId(payload?.targetId);
  if (source === null || target === null || source === target) return null;
  const from = files.findIndex(file => fileId(file.id) === source);
  const to = files.findIndex(file => fileId(file.id) === target);
  if (from < 0 || to < 0) return null;
  const next = files.slice();
  next.splice(to,0,next.splice(from,1)[0]);
  return next;
}

export function presentedOrder(files,rows) {
  if (!Array.isArray(rows) || rows.length !== files.length) return null;
  const remaining = new Map(files.map(file => [fileId(file.id),file]));
  const next = [];
  for (const row of rows) {
    const id = fileId(row?.id);
    if (!remaining.has(id)) return null;
    next.push(remaining.get(id));
    remaining.delete(id);
  }
  return next;
}
