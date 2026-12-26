import { PotokSDK } from 'potok-sdk';
import { credentials, loadForm } from './form.js';
import { safeAddress, sourceTypes } from '../utils/address.js';
import { checkSource } from '../data/search.js';
import { issueText, requestIssue, responseIssue, serviceName } from '../utils/issues.js';

const { VStack, HStack, Text, Select, Input, Button, Heading, Divider } = PotokSDK.ui.components;
const { SettingsPage, SettingsSection, SettingsRow, SettingsFooter } = PotokSDK.ui.components;
const hasSettings = [SettingsPage, SettingsSection, SettingsRow, SettingsFooter]
  .every(builder => typeof builder === 'function');
const slotId = 'torrents-search-source';
const players = [
  { value: 'torrentgo', label: 'TorrentGo' },
  { value: 'torrserver', label: 'TorrServer' },
  { value: 'torbox', label: 'TorBox' },
  { value: 'realdebrid', label: 'Real-Debrid' },
];
const t = key => PotokSDK.i18n.t(`potok-torrents:${key}`);
const providers = sourceTypes.map(value => ({ value, label: serviceName(value) }));
const description = text => Text(text).style('potok-settings-description');
let initialized = false;

function section(id, key, rows) {
  const title = t(`settings.${key}`);
  const contents = rows.flatMap((item,i) => i ? [Divider().margin(0),item] : [item]);
  if (hasSettings) return SettingsSection({ title }).children(contents);
  return VStack().id(id).style('potok-settings-section').spacing(8).children([
    Heading(title).level(2).style('potok-settings-section-title'),
    ...contents,
  ]);
}

function row(id, label, controls, hint, nativeLabel = false) {
  if (hasSettings) {
    const options = hint ? { label, description: hint } : { label };
    return SettingsRow(options).children(controls);
  }
  // Legacy hosts render labels directly on their input and select widgets.
  if (nativeLabel) controls[0].label(label);
  return VStack().id(`row-${id}`).style('potok-settings-row').spacing(4).children([
    ...(!nativeLabel ? [Text(label).style('potok-settings-label')] : []),
    ...(hint ? [description(hint)] : []),
    VStack().style('potok-settings-control').spacing(4).children(controls),
  ]);
}

export async function initSettings(checkConnection, onSaved) {
  if (initialized) return;
  initialized = true;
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
  let sourceResult = '';
  let checkingSource = false;
  let error = '';
  const render = () => PotokSDK.ui.render(layout(), slotId);
  const reset = key => { versions[key] = (versions[key] || 0) + 1; };
  const action = (id, label, handler, variant = 'ghost', disabled = false) =>
    Button(t(`settings.${label}`)).id(id).variant(variant).disabled(disabled || saving).onClick(handler);

  function refresh() {
    sourceResult = '';
    checkingSource = false;
    checkResult = error = '';
    revision++;
    render();
  }

  function change(key, value) {
    if (saving || value === form.value(key)) return;
    form.edit(key, value);
    if (key === 'torrServerURL') credentials.torrserver.forEach(reset);
    if (key === 'source-1-type' || key === 'source-1-url') reset('source-1-apiKey');
    refresh();
  }

  function selector(key, choices, label = t(`settings.${key}`)) {
    const options = [{ value: '', label: t('settings.none') }, ...choices];
    const select = Select(key).id(key).options(options)
      .selected(form.value(key)).disabled(saving).onChange(selection => {
        const value = Array.isArray(selection) ? selection[0] : selection;
        if (options.some(option => option.value === value)) change(key, value);
      });
    return row(key, label, [select], '', true);
  }

  function input(key, labelKey, hint, secret = false) {
    const label = t(`config.${labelKey}`);
    const version = versions[key] || 0;
    const control = Input(`${key}-${version}`).id(key)
      .inputType(secret ? 'password' : 'text').disabled(saving)
      .value(secret ? '' : form.displayAddress(key)).onChange(value => change(key, value));
    if (!secret) return row(key, label, [control], hint, true);
    const children = [control];
    if (form.changed(key) || form.present(key)) {
      const removed = form.value(key) === null;
      const hint = removed ? 'removed' : form.changed(key) ? 'replacement' : 'saved';
      control.placeholder(t(`settings.${hint}`));
      children.push(action(`clear-${key}`, removed ? 'undo' : 'clear', () => {
        reset(key);
        change(key, !removed && form.saved(key) ? null : '');
      }));
    }
    // Change the host edit-buffer identity on removal, reset and save.
    if (hasSettings) {
      const group = VStack().id(`field-${key}-${version}`).style('potok-input-group').spacing(4).children(children);
      return row(key, label, [group], hint);
    }
    return row(`${key}-${version}`, label, children, hint, true);
  }

  function details(rows, id, label, keys, hint, defaultOpen = false) {
    const open = expanded[id] ?? defaultOpen;
    // The host's password buffer cannot be restored from a rendered layout.
    const locked = () => open && keys.some(form.changed);
    const button = action(id, open ? 'hideAuth' : 'addAuth', () => {
      if (saving || locked()) return;
      expanded[id] = !open;
      render();
    }, 'ghost', locked());
    rows.push(row(id, label, [button], hint));
    return open;
  }

  function auth(provider, optional) {
    const keys = credentials[provider];
    const children = [];
    if (optional) {
      const configured = keys.some(key => form.saved(key) || form.changed(key));
      if (!details(children, `auth-${provider}`, t('settings.authorization'), keys, '', configured)) return children;
    }
    for (const key of keys) {
      const hint = key === keys[keys.length - 1] ? t('settings.localStorage') : '';
      children.push(input(key, key, hint, true));
    }
    return children;
  }

  async function testConnection() {
    if (checking || saving) return;
    const request = revision;
    const name = form.value('torrentBackend');
    checking = true;
    checkResult = '';
    render();
    let result;
    try {
      result = await form.check(checkConnection);
    } catch (failure) {
      result = {issue:failure?.reason ? failure : requestIssue(name,failure)};
    }
    checking = false;
    if (request === revision) {
      if (result?.configured === false) checkResult = t('errors.backendNotConfigured');
      else if (result?.online === true) checkResult = t('settings.connected');
      else checkResult = issueText(result?.issue || responseIssue(name,result?.status));
    }
    render();
  }

  function finish() {
    revision++;
    sourceResult = '';
    checkingSource = false;
    checkResult = error = '';
    for (const key of Object.values(credentials).flat()) reset(key);
    reset('source-1-apiKey');
    delete expanded['auth-torrserver'];
  }

  async function testSource() {
    const source = form.source();
    if (saving || checkingSource || !source) return;
    const request = revision;
    checkingSource = true;
    sourceResult = '';
    render();
    let message;
    try {
      if (!safeAddress(source.url)) message = t('errors.invalidAddress');
      else {
        await checkSource(source);
        message = t('settings.connected');
      }
    } catch (failure) {
      message = issueText(failure);
    } finally {
      if (request === revision) {
        checkingSource = false;
        sourceResult = message;
        render();
      }
    }
  }

  function searchRows() {
    const rows = [selector('source-1-type', providers, t('settings.searchSource'))];
    const type = form.value('source-1-type');
    if (!type) return rows;
    if (!details(rows, 'source-details', t('settings.connection'), ['source-1-apiKey'], serviceName(type))) return rows;
    const changed = form.changedServer('source-1-url') || form.changedServer('source-1-type');
    const hint = changed ? t('settings.sourceChange') : type === 'torznab' ? t('settings.feedUrl') : '';
    rows.push(
      input('source-1-url', 'sourceUrl', hint),
      input('source-1-apiKey', 'sourceApiKey', t('settings.localStorage'), true),
      row('check-source-1', t('settings.connection'), [
        action('check-source-1', checkingSource ? 'checking' : 'checkConnection', testSource, 'secondary', checkingSource),
      ], sourceResult),
    );
    return rows;
  }

  function resetForm() {
    if (saving) return;
    form.cancel();
    finish();
    render();
  }

  async function save() {
    if (!form.dirty() || saving) return;
    saving = true;
    render();
    try {
      error = await form.commit();
      if (!error) {
        finish();
        void onSaved?.();
      }
    } catch {
      error = 'errors.storage';
    }
    saving = false;
    render();
  }

  function playbackRows() {
    const backend = form.value('torrentBackend');
    const player = players.find(item => item.value === backend);
    const playback = [selector('torrentBackend', players)];
    if (!player || !details(playback, 'playback-details', `${t('settings.access')} ${player.label}`,
      credentials[backend] || [])) return playback;
    if (backend === 'torrentgo') playback.push(input('torrentGoURL', 'torrentGoUrl'));
    else if (backend === 'torrserver') {
      const url = form.value('torrServerURL');
      const warnings = [];
      if (form.changedServer('torrServerURL')) warnings.push(t('settings.serverChange'));
      if (url && !/^https:\/\//i.test(url) && credentials.torrserver.some(form.present)) {
        warnings.push(t('settings.basicAuthHttp'));
      }
      playback.push(input('torrServerURL', 'torrServerURL', warnings.join(' ')), ...auth('torrserver', true));
    } else playback.push(...auth(backend, false));
    if (checkConnection) {
      const check = action('check-connection', checking ? 'checking' : 'checkConnection', testConnection, 'secondary', checking);
      playback.push(row('connection', t('settings.connection'), [check], checkResult));
    }
    return playback;
  }

  function layout() {
    const children = [
      section('pt-search', 'search', searchRows()),
      Divider().margin(0),
      section('pt-playback', 'playback', playbackRows()),
    ];
    if (error) children.push(description(t(error)));
    const dirty = form.dirty() || saving;
    if (dirty) {
      const footer = hasSettings ? SettingsFooter() : HStack().style('potok-settings-footer').spacing(8);
      children.push(footer.children([
        action('cancel-settings', 'cancel', resetForm),
        action('save-settings', saving ? 'saving' : 'save', save, 'primary'),
      ]));
    }
    const page = hasSettings ? SettingsPage({
      title: t('settings.title'),
      keywords: [
        ...players.map(item => item.label), ...providers.map(item => item.label),
        t('settings.playback'), t('settings.search'), t('settings.authorization'),
      ],
      replacesConfig: true,
      dirty,
      onReset: resetForm,
    }) : VStack().style('potok-settings-page potok-settings-replaces-config').spacing(20);
    return page.id('settings').children(children);
  }
  await PotokSDK.registerSlotContribution({
    slotName: 'settings-tabs', id: slotId,
    render: () => ({ label: t('settings.title'), layout: layout() }),
  });
  render();
}
