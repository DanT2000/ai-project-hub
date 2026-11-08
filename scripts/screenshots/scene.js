// Writes the Demo profile settings for one screenshot scene:
// node scene.js <main|search|explorer> [file] [query] [panel|explorer]   (WIDEN=n widens the side bar n steps)
const fs = require('fs');
const path = require('path');

const [name, file = '', query = '', location = 'panel'] = process.argv.slice(2);
const D = __dirname;
const root = path.join(D, 'Проекты');
// the folder of the "Demo" profile: %APPDATA%/Code/User/profiles/<id>, see userDataProfiles in globalStorage/storage.json
const profile = process.env.DEMO_PROFILE_DIR;
if (!profile) throw new Error('set DEMO_PROFILE_DIR to the Demo profile folder');
const settings = {
  'claudeProjectHub.rootFolder': root,
  'claudeProjectHub.claudeDataDir': path.join(D, 'claude'),
  'claudeProjectHub.pinnedProjects': [path.join(root, 'Работа', 'Пекарня'), path.join(root, 'Telegram-бот доставки')],
  'claudeProjectHub.location': location,
  'workbench.startupEditor': 'none',
  'workbench.tips.enabled': false,
  'workbench.secondarySideBar.defaultVisibility': 'hidden',
  'chat.disableAIFeatures': true,
  'chat.commandCenter.enabled': false,
  'git.enabled': false,
  'git.openRepositoryInParentFolders': 'never',
  'extensions.ignoreRecommendations': true,
  'editor.minimap.enabled': false,
  'editor.lightbulb.enabled': 'off',
  'update.titleBar': 'none',
  'demoDriver.scene': {
    name,
    file,
    query,
    view: location === 'explorer' ? 'explorer' : 'hub',
    widen: Number(process.env.WIDEN || 0),
    focus:
      location === 'explorer'
        ? ['claudeProjectHub.explorerChats.focus', 'claudeProjectHub.explorerProjects.focus']
        : [],
    marker: path.join(D, 'ready.txt'),
  },
};
fs.mkdirSync(profile, { recursive: true });
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify(settings, null, 2));
console.log(`scene ${name} written`);
