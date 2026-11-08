// Screenshot helper: arranges the window for one scene and leaves a marker file when it is ready.
// The scene comes from the "demoDriver.scene" setting of the profile it is installed in.
const vscode = require('vscode');
const fs = require('fs');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const run = (command, ...args) =>
  Promise.resolve(vscode.commands.executeCommand(command, ...args)).catch(e => console.error(command, e));

exports.activate = async () => {
  const scene = vscode.workspace.getConfiguration('demoDriver').get('scene');
  if (!scene || !scene.name || !scene.marker) return;
  await sleep(scene.delay ?? 3000);
  await run('workbench.action.closeAuxiliaryBar');
  await run('workbench.action.closePanel');
  await run('workbench.action.closeAllEditors');
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
  if (folder && scene.file) {
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(folder, scene.file));
    await vscode.window.showTextDocument(doc, { preview: false });
  }
  await run(scene.view === 'explorer' ? 'workbench.view.explorer' : 'workbench.view.extension.claudeProjectHub');
  for (const command of scene.focus ?? []) await run(command);
  // the side bar grows as the editor next to it shrinks; its width is kept between launches
  await run('workbench.action.focusActiveEditorGroup');
  for (let i = 0; i < (scene.widen ?? 0); i++) await run('workbench.action.decreaseViewWidth');
  await run('notifications.clearAll');
  await sleep(2000);
  if (scene.name === 'search') {
    run('claudeProjectHub.searchChats', scene.query || '');
    await sleep(3000);
  }
  fs.writeFileSync(scene.marker, 'ready');
};

exports.deactivate = () => {};
