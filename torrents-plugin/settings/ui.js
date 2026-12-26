import { PotokSDK } from 'potok-sdk';
import { credentials, loadForm } from './form.js';
import { safeAddress, sourceTypes } from '../utils/address.js';
import { checkSource } from '../data/search.js';
import { issueText, requestIssue, responseIssue, serviceName } from '../utils/issues.js';

const { VStack, HStack, Text, Select, Input, Button, Heading } = PotokSDK.ui.components;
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
  if (hasSettings) return SettingsSection({ title }).children(rows);
  return VStack().id(id).style('potok-settings-section').spacing(12).children([
    Heading(title).level(2).style('potok-settings-section-title'),
    ...rows,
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
  const results = new Map();
  const pending = new Set();
  let error = '';
  const render = () => PotokSDK.ui.render(layout(), slotId);
  const reset = key => { versions[key] = (versions[key] || 0) + 1; };
  const action = (id, label, handler, variant = 'ghost', disabled = false) =>
    Button(t(`settings.${label}`)).id(id).variant(variant).disabled(disabled || saving).onClick(handler);

  function refresh() {
    results.clear();
    checkResult = error = '';
    revision++;
    render();
  }

  function change(key, value) {
    if (saving || value === form.value(key)) return;
    form.edit(key, value);
    if (key === 'torrServerURL') credentials.torrserver.forEach(reset);
    if (/-(url|type)$/.test(key)) reset(key.replace(/-(url|type)$/, '-apiKey'));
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
      const group = VStack().id(`field-${key}-${version}`).spacing(4).children(children);
      return row(key, label, [group], hint);
    }
    return row(`${key}-${version}`, label, children, hint, true);
  }

  function auth(provider, optional) {
    const keys = credentials[provider];
    const open = expanded[provider] ?? keys.some(key => form.saved(key) || form.changed(key));
    const children = [];
    if (optional) {
      const toggle = action(`auth-${provider}`, open ? 'hideAuth' : 'addAuth',
        () => { expanded[provider] = !open; render(); });
      children.push(row(`auth-${provider}`, t('settings.authorization'), [toggle]));
      if (!open) return children;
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
    results.clear();
    checkResult = error = '';
    for (const key of Object.values(credentials).flat()) reset(key);
    for (const id of form.sources()) reset(`${id}-apiKey`);
    for (const key of Object.keys(expanded)) delete expanded[key];
  }

  async function testSource(id) {
    if (saving || pending.has(id) || !form.sources().includes(id)) return;
    const source = form.source(id);
    const request = revision;
    pending.add(id);
    results.delete(id);
    render();
    let message;
    try {
      if (!sourceTypes.includes(source.type)) message = t('errors.missingType');
      else if (!safeAddress(source.url)) message = t('errors.invalidAddress');
      else {
        await checkSource(source);
        message = t('settings.connected');
      }
    } catch (failure) {
      message = issueText(failure);
    } finally {
      pending.delete(id);
      if (request === revision) results.set(id, message);
      render();
    }
  }

  function searchRows() {
    const rows = [];
    const ids = form.sources();
    for (const id of ids) {
      const { type, enabled } = form.source(id);
      const group = ids.filter(other => form.value(`${other}-type`) === type);
      const provider = providers.find(p => p.value === type);
      const title = provider?.label ?? t('settings.searchSource');
      const name = group.length > 1 ? `${title} #${group.indexOf(id) + 1}` : title;
      const changed = form.changedServer(`${id}-url`) || form.changedServer(`${id}-type`);
      rows.push(
        selector(`${id}-type`, providers, t('settings.sourceType')),
        input(`${id}-url`, 'sourceUrl', changed ? t('settings.sourceChange') :
          t(type === 'torznab' ? 'settings.feedUrl' : 'settings.baseUrl')),
        input(`${id}-apiKey`, ['jackett','prowlarr'].includes(type) ? 'requiredKey' : 'sourceApiKey', t('settings.localStorage'), true),
        row(`check-${id}`, `${t('settings.connection')}: ${name}`, [
          action(`check-${id}`, pending.has(id) ? 'checking' : 'checkConnection',
            () => testSource(id), 'secondary', pending.has(id)),
        ], results.get(id)),
        row(`toggle-${id}`, `${name}: ${t(enabled ? 'settings.enabled' : 'settings.disabled')}`, [
          action(`toggle-${id}`, enabled ? 'disable' : 'enable', () => change(`${id}-enabled`, !enabled)),
        ]),
        row(`remove-${id}`, name, [
          action(`remove-${id}`, 'removeSource', () => {
            if (saving) return;
            form.removeSource(id);
            refresh();
          }),
        ]),
      );
    }
    rows.push(row('add-source', t('settings.searchSource'), [
      action('add-source', 'addSource', () => {
        if (saving) return;
        form.addSource();
        refresh();
      }, 'secondary'),
    ]));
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

  function layout() {
    const backend = form.value('torrentBackend');
    const player = players.find(item => item.value === backend);
    const playback = [selector('torrentBackend', players)];
    if (backend === 'torrentgo') playback.push(input('torrentGoURL', 'torrentGoUrl'));
    else if (backend === 'torrserver') {
      const url = form.value('torrServerURL');
      const warnings = [];
      if (form.changedServer('torrServerURL')) warnings.push(t('settings.serverChange'));
      if (url && !/^https:\/\//i.test(url) && credentials.torrserver.some(form.present)) {
        warnings.push(t('settings.basicAuthHttp'));
      }
      playback.push(input('torrServerURL', 'torrServerURL', warnings.join(' ')), ...auth('torrserver', true));
    } else if (player) playback.push(...auth(backend, false));
    if (player && checkConnection) {
      const check = action('check-connection', checking ? 'checking' : 'checkConnection', testConnection, 'secondary', checking);
      playback.push(row('connection', `${t('settings.connection')}: ${player.label}`, [check], checkResult));
    }
    const children = [
      section('pt-playback', 'playback', playback),
      section('pt-search', 'search', searchRows()),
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
