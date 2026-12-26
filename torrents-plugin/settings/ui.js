import { PotokSDK } from 'potok-sdk';
import { credentials, loadForm } from './form.js';
import { safeAddress, sourceTypes } from '../utils/address.js';
import { checkSource } from '../data/search.js';
import { issueText, requestIssue, responseIssue, serviceName } from '../utils/issues.js';

const { VStack, HStack, Text, Select, Input, Button, Heading, Divider } = PotokSDK.ui.components;
const { SettingsPage, SettingsSection, SettingsRow, SettingsFooter } = PotokSDK.ui.components;
const hasSettings = [SettingsPage, SettingsSection, SettingsRow, SettingsFooter]
  .every(builder => typeof builder === 'function');
const { SettingsGroup, SettingsGrid, SettingsActions, SettingsStatus, SettingsNotice, SettingsDisclosure } = PotokSDK.ui.components;
const extended = hasSettings && [SettingsGroup, SettingsGrid, SettingsActions, SettingsStatus, SettingsNotice, SettingsDisclosure]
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

function section(id, key, icon, rows) {
  const title = t(`settings.${key}`);
  if (extended) return SettingsSection({ title, icon }).id(id).children(rows);
  const contents = rows.flatMap((item,i) => i ? [Divider().margin(0),item] : [item]);
  if (hasSettings) return SettingsSection({ title }).children(contents);
  return VStack().id(id).style('potok-settings-section').spacing(8).children([
    Heading(title).level(2).style('potok-settings-section-title'),
    ...contents,
  ]);
}

function row(id, label, controls, hint, nativeLabel = false, icon) {
  if (hasSettings) {
    const options = hint ? { label, description: hint } : { label };
    if (extended && icon) options.icon = icon;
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
  let checkResult = null;
  let sourceResult = null;
  let checkingSource = false;
  let error = '';
  const render = () => PotokSDK.ui.render(layout(), slotId);
  const reset = key => { versions[key] = (versions[key] || 0) + 1; };
  const action = (id, label, handler, variant = 'ghost', disabled = false) =>
    Button(t(`settings.${label}`)).id(id).variant(variant).disabled(disabled || saving).onClick(handler);

  function refresh() {
    sourceResult = checkResult = null;
    checkingSource = false;
    error = '';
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
    return row(key, label, [select], '', true, key === 'torrentBackend' ? 'play' : 'database');
  }

  function input(key, labelKey, hint, secret = false) {
    const label = t(`config.${labelKey}`);
    const version = versions[key] || 0;
    const control = Input(`${key}-${version}`).id(key)
      .inputType(secret ? 'password' : 'text').disabled(saving)
      .value(secret ? '' : form.displayAddress(key)).onChange(value => change(key, value));
    if (!secret) return row(key, label, [control], hint, true, 'link');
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
      const icon = key === 'torrServerUsername' ? 'user' : key === 'torrServerPassword' ? 'lock' : 'key-round';
      return row(key, label, [group], hint, false, icon);
    }
    return row(`${key}-${version}`, label, children, hint, true);
  }

  function details(id, label, icon, keys, content, hint = '', defaultOpen = false) {
    const open = expanded[id] ?? defaultOpen;
    // The host's password buffer cannot be restored from a rendered layout.
    const locked = () => open && keys.some(form.changed);
    const onToggle = () => {
      if (saving || locked()) return;
      expanded[id] = !open;
      render();
    };
    const children = open ? content() : [];
    if (extended) {
      return [SettingsDisclosure({
        label, icon, expanded: open, onToggle, disabled: saving || locked(),
      }).id(id).children(children)];
    }
    const button = action(id, open ? 'hideAuth' : 'addAuth', onToggle, 'ghost', locked());
    return [row(id, label, [button], hint), ...children];
  }

  function storageNotice() {
    return SettingsNotice({ text: t('settings.localStorage'), tone: 'info', icon: 'shield-alert' });
  }

  function secretFields(keys) {
    const hint = t('settings.localStorage');
    const fields = keys.map((key, i) => input(key, key, !extended && i === keys.length - 1 ? hint : '', true));
    if (!extended) return fields;
    if (fields.length > 1) return [SettingsGrid({ columns: 2 }).children(fields), storageNotice()];
    return [...fields, storageNotice()];
  }

  function connection(id, pending, handler, result) {
    const check = action(id, pending ? 'checking' : 'checkConnection', handler, 'secondary', pending);
    if (!extended) return row(id === 'check-connection' ? 'connection' : id, t('settings.connection'), [check], result?.text);
    const children = [check];
    if (result) children.push(SettingsStatus({
      text: result.text, tone: result.ok ? 'success' : 'error', icon: result.ok ? 'circle-check' : 'circle-alert',
    }));
    return SettingsActions().children(children);
  }

  async function testConnection() {
    if (checking || saving) return;
    const request = revision;
    const name = form.value('torrentBackend');
    checking = true;
    checkResult = null;
    render();
    let result;
    try {
      result = await form.check(checkConnection);
    } catch (failure) {
      result = {issue:failure?.reason ? failure : requestIssue(name,failure)};
    }
    checking = false;
    if (request === revision) {
      if (result?.configured === false) checkResult = { text: t('errors.backendNotConfigured') };
      else if (result?.online === true) checkResult = { text: t('settings.connected'), ok: true };
      else checkResult = { text: issueText(result?.issue || responseIssue(name,result?.status)) };
    }
    render();
  }

  function finish() {
    revision++;
    sourceResult = checkResult = null;
    checkingSource = false;
    error = '';
    for (const key of Object.values(credentials).flat()) reset(key);
    reset('source-1-apiKey');
    delete expanded['auth-torrserver'];
  }

  async function testSource() {
    const source = form.source();
    if (saving || checkingSource || !source) return;
    const request = revision;
    checkingSource = true;
    sourceResult = null;
    render();
    let message;
    try {
      if (!safeAddress(source.url)) message = { text: t('errors.invalidAddress') };
      else {
        await checkSource(source);
        message = { text: t('settings.connected'), ok: true };
      }
    } catch (failure) {
      message = { text: issueText(failure) };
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
    rows.push(...details('source-details', t('settings.connection'), 'plug', ['source-1-apiKey'], () => {
      const changed = form.changedServer('source-1-url') || form.changedServer('source-1-type');
      const hint = changed ? t('settings.sourceChange') : type === 'torznab' ? t('settings.feedUrl') : '';
      const fields = [
        input('source-1-url', 'sourceUrl', extended && changed ? '' : hint),
        input('source-1-apiKey', 'sourceApiKey', extended ? '' : t('settings.localStorage'), true),
      ];
      const check = connection('check-source-1', checkingSource, testSource, sourceResult);
      if (!extended) return [...fields, check];
      return [SettingsGroup().children([
        SettingsGrid({ columns: 2 }).children(fields),
        ...(changed ? [SettingsNotice({ text: hint, tone: 'warning', icon: 'triangle-alert' })] : []),
        storageNotice(),
        check,
      ])];
    }, serviceName(type)));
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
    if (!player) return playback;
    return [...playback, ...details('playback-details', `${t('settings.access')} ${player.label}`,
      'server', credentials[backend] || [], () => playbackFields(backend))];
  }

  function playbackFields(backend) {
    const playback = [];
    if (backend === 'torrentgo') playback.push(input('torrentGoURL', 'torrentGoUrl'));
    else if (backend === 'torrserver') {
      const url = form.value('torrServerURL');
      const warnings = [];
      if (form.changedServer('torrServerURL')) warnings.push(t('settings.serverChange'));
      if (url && !/^https:\/\//i.test(url) && credentials.torrserver.some(form.present)) {
        warnings.push(t('settings.basicAuthHttp'));
      }
      playback.push(input('torrServerURL', 'torrServerURL', extended ? '' : warnings.join(' ')));
      if (extended && warnings.length) {
        playback.push(SettingsNotice({ text: warnings.join(' '), tone: 'warning', icon: 'triangle-alert' }));
      }
      const keys = credentials.torrserver;
      const configured = keys.some(key => form.saved(key) || form.changed(key));
      playback.push(...details('auth-torrserver', t('settings.authorization'), 'lock', keys,
        () => secretFields(keys), '', configured));
    } else playback.push(...secretFields(credentials[backend]));
    if (checkConnection) {
      playback.push(connection('check-connection', checking, testConnection, checkResult));
    }
    return extended ? [SettingsGroup().children(playback)] : playback;
  }

  function layout() {
    const children = [
      section('pt-search', 'search', 'search', searchRows()),
      Divider().margin(0),
      section('pt-playback', 'playback', 'monitor-play', playbackRows()),
    ];
    if (error) children.push(extended
      ? SettingsNotice({ text: t(error), tone: 'error', icon: 'circle-alert' })
      : description(t(error)));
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
