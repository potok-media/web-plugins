import { PotokSDK } from 'potok-sdk';
import { components } from './sdk.js';
import { installStyles } from './styles.js';
import { credentials, loadForm, safeAddress } from './form.js';

const { VStack, Text, Select, Input, Button, Heading } = components;
const slotId = 'torrents-search-source';
const players = [
  { value: 'torrentgo', label: 'TorrentGo' },
  { value: 'torrserver', label: 'TorrServer' },
  { value: 'torbox', label: 'TorBox' },
  { value: 'realdebrid', label: 'Real-Debrid' },
];
const t = key => PotokSDK.i18n.t(`potok-torrents:${key}`);
const note = (key, style = 'pt-note') => Text(t(key)).style(style);
let initialized = false;

export async function initSettings(checkConnection) {
  if (initialized) return;
  initialized = true;
  installStyles();
  let form;
  try {
    form = await loadForm();
  } catch {
    initialized = false;
    await PotokSDK.ui.showHUD('error', t('errors.storage'));
    return;
  }

  const expanded = {};
  const versions = {};
  let revision = 0;
  let saving = false;
  let checking = false;
  let checkResult = '';
  let error = '';
  const render = () => PotokSDK.ui.render(layout(), slotId);
  const reset = key => { versions[key] = (versions[key] || 0) + 1; };
  const action = (id, label, handler, style, disabled = false) =>
    Button(t(`settings.${label}`)).id(id).variant(style === 'pt-save' ? 'primary' : 'ghost')
      .style(style).disabled(disabled || saving).onClick(handler);

  function change(key, value) {
    if (saving) return;
    form.edit(key, value);
    if (key === 'torrServerURL') credentials.torrserver.forEach(reset);
    if (key === 'jacredURL') reset('jacredApiKey');
    checkResult = error = '';
    revision++;
    render();
  }

  function selector(key, options) {
    return Select(key).id(key).label(t(`settings.${key}`)).options(options)
      .selected(form.value(key)).disabled(saving).onChange(selection => {
        const value = Array.isArray(selection) ? selection[0] : selection;
        if (options.some(option => option.value === value)) change(key, value);
      });
  }

  function input(key, label, secret = false) {
    const version = versions[key] || 0;
    const raw = secret ? '' : form.value(key);
    const control = Input(`${key}-${version}`).id(key).label(t(`config.${label}`))
      .inputType(secret ? 'password' : 'text').disabled(saving)
      .value(safeAddress(raw) ? raw : '').onChange(value => change(key, value));
    if (!secret) return control;
    const children = [control];
    if (form.changed(key) || form.present(key)) {
      const removed = form.value(key) === null;
      const hint = removed ? 'removed' : form.changed(key) ? 'replacement' : 'saved';
      control.placeholder(t(`settings.${hint}`));
      children.push(action(`clear-${key}`, removed ? 'undo' : 'clear', () => {
        reset(key);
        change(key, !removed && form.saved(key) ? null : '');
      }, 'pt-clear'));
    }
    return VStack().id(`field-${key}-${version}`).style('pt-secret').spacing(4).children(children);
  }

  function auth(provider, optional) {
    const keys = credentials[provider];
    const open = expanded[provider] ?? keys.some(key => form.saved(key) || form.changed(key));
    const children = [];
    if (optional) {
      children.push(action(`auth-${provider}`, open ? 'hideAuth' : provider === 'jacred' ? 'addKey' : 'addAuth',
        () => { expanded[provider] = !open; render(); }, 'pt-disclosure'));
      if (!open) return children;
    }
    for (const key of keys) children.push(input(key, key, true));
    children.push(note('settings.localStorage'));
    return children;
  }

  async function testConnection() {
    if (checking || saving) return;
    const request = revision;
    checking = true;
    checkResult = '';
    render();
    let result;
    try {
      result = await form.check(checkConnection);
    } catch (failure) {
      result = { status: Number(/\b(401|403)\b/.exec(failure?.message)?.[1]) };
    }
    checking = false;
    if (request === revision) {
      if (result?.configured === false) checkResult = 'errors.backendNotConfigured';
      else if (result?.online === true) checkResult = 'settings.connected';
      else if ([401, 403].includes(result?.status)) checkResult = 'errors.backendUnauthorized';
      else checkResult = 'errors.backendUnavailable';
    }
    render();
  }

  function finish() {
    revision++;
    checkResult = error = '';
    for (const key of Object.values(credentials).flat()) reset(key);
    for (const key of Object.keys(expanded)) delete expanded[key];
  }

  async function save() {
    if (!form.dirty() || saving) return;
    saving = true;
    render();
    try {
      error = await form.commit();
      if (!error) finish();
    } catch {
      error = 'errors.storage';
    }
    saving = false;
    render();
  }

  function layout() {
    const backend = form.value('torrentBackend');
    const player = players.find(item => item.value === backend);
    const playback = [Heading(t('settings.playback')).level(2).style('pt-heading'), selector('torrentBackend', players)];
    if (backend === 'torrentgo') playback.push(input('torrentGoURL', 'torrentGoUrl'));
    else if (backend === 'torrserver') {
      playback.push(input('torrServerURL', 'torrServerURL'));
      if (form.changedServer('torrServerURL')) playback.push(note('settings.serverChange', 'pt-warning'));
      playback.push(...auth('torrserver', true));
      const url = form.value('torrServerURL');
      if (url && !/^https:\/\//i.test(url) && credentials.torrserver.some(form.present)) {
        playback.push(note('settings.basicAuthHttp', 'pt-warning'));
      }
    } else if (player) playback.push(...auth(backend, false));
    else playback.push(note('errors.backendNotConfigured', 'pt-warning'));
    if (player && checkConnection) {
      const check = [action('check-connection', checking ? 'checking' : 'checkConnection', testConnection, 'pt-check', checking)];
      const status = checkResult ? `${player.label}: ${t(checkResult)}` : player.label;
      check.push(Text(status).style(checkResult.startsWith('errors.') ? 'pt-warning' : 'pt-note'));
      playback.push(VStack().style('pt-connection').spacing(6).children(check));
    }
    const search = [Heading(t('settings.search')).level(2).style('pt-heading'), selector('searchSource', [
      { label: t('settings.searchSourcePotok'), value: 'potok' },
      { label: t('settings.searchSourceJacred'), value: 'jacred' },
    ])];
    if (form.value('searchSource') === 'jacred') {
      search.push(input('jacredURL', 'jacredUrl'));
      if (form.changedServer('jacredURL')) search.push(note('settings.jacredChange', 'pt-warning'));
      search.push(...auth('jacred', true));
    } else search.push(input('searchEngineURL', 'searchEngineUrl'));
    const actions = [
      action('cancel-settings', 'cancel', () => { form.cancel(); finish(); render(); }, 'pt-cancel', !form.dirty()),
      action('save-settings', saving ? 'saving' : 'save', save, 'pt-save', !form.dirty()),
    ];
    return VStack().style('potok-torrents-settings').spacing(20).children([
      VStack().id('pt-playback').style('pt-section').spacing(10).children(playback),
      VStack().id('pt-search').style('pt-section').spacing(10).children(search),
      ...(error ? [note(error, 'pt-warning')] : []),
      VStack().id('pt-actions').style('pt-actions').spacing(8).children(actions),
    ]);
  }
  await PotokSDK.registerSlotContribution({
    slotName: 'settings-tabs', id: slotId,
    render: () => ({ label: t('settings.title'), layout: layout() }),
  });
  render();
}
