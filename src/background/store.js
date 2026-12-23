'use strict';

// All saved data. Accounts get one key each ("a:<handle>"), so saving one never rewrites the rest.

const ACTIVITY_MAX = 1000;

const store = {
  settings: structuredClone(DEFAULT_SETTINGS),
  accounts: new Map(),   // handle -> X's whole "about" answer, plus `at`
  activity: [],          // newest first: { id, handle, reason, country, text, time, verdict }
  saved: {},             // what was on disk at startup: waiting, actions, lookupId

  async load() {
    const all = await browser.storage.local.get(null);
    for (const [k, v] of Object.entries(all)) if (k.startsWith('a:')) this.accounts.set(k.slice(2), v);
    const { autoAction, ...settings } = all.settings ?? {};
    // Until 2.6.2 there was one choice for all places that were hidden.
    if (['mute', 'block'].includes(autoAction)) settings.blocked = Object.fromEntries(Object.entries(settings.blocked ?? {}).map(([place, mode]) => [place, mode === 'all' ? autoAction : mode]));
    this.settings = { ...this.settings, ...settings };
    this.activity = all.activity ?? [];
    this.saved = all;
  },

  saveSettings(changes) {
    this.settings = { ...this.settings, ...changes };
    return browser.storage.local.set({ settings: this.settings });
  },

  saveAccount(handle, about, at = Date.now()) {
    const record = { ...about, at };
    this.accounts.set(handle, record);
    return browser.storage.local.set({ ['a:' + handle]: record });
  },

  // Many at once: [handle, record].
  saveAccounts(records) {
    for (const [h, r] of records) this.accounts.set(h, r);
    return browser.storage.local.set(Object.fromEntries(records.map(([h, r]) => ['a:' + h, r])));
  },

  addActivity(entry) {
    const old = this.activity.find(a => a.id === entry.id);
    if (old) { old.verdict = entry.verdict; old.reason = entry.reason; old.country = entry.country; }
    else this.activity = [entry, ...this.activity].slice(0, ACTIVITY_MAX);
    this.saveSoon('activity', () => this.activity);
  },

  // A post dimmed while its author was unknown turned out fine.
  dropDimmed(id) {
    const i = this.activity.findIndex(a => a.id === id && a.verdict === 'dim');
    if (i < 0) return;
    this.activity.splice(i, 1);
    this.saveSoon('activity', () => this.activity);
  },

  timers: {},
  saveSoon(key, value) {
    this.timers[key] ??= setTimeout(() => {
      delete this.timers[key];
      browser.storage.local.set({ [key]: value() });
    }, 500);
  },
};
