const assert = require('node:assert/strict');
const fs = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const ts = require('typescript');
const React = require('react');
const {renderToStaticMarkup} = require('react-dom/server');
const read = p => fs.readFileSync(join(__dirname,'..',p),'utf8');

test('back, close and both sound states share an accessible outline icon family', () => {
  const file='components/ConnectInterfaceIcon.tsx';
  assert.ok(fs.existsSync(join(__dirname,'..',file)), 'shared glyph module must exist');
  const js = ts.transpileModule(read(file),{compilerOptions:{
    module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2020
  }}).outputText;
  const exports={};
  vm.runInNewContext(js,{exports,require},{timeout:1000});
  const render = name => renderToStaticMarkup(React.createElement(exports.default,{name,size:19}));
  const icons = new Map(['back','close','sound','sound-off'].map(n=>[n,render(n)]));
  for (const [name,svg] of icons) {
    for (const mark of ['width="19"','height="19"','viewBox="0 0 24 24"','aria-hidden="true"',
      'focusable="false"','stroke="currentColor"','stroke-width="1.9"','stroke-linecap="round"',
      'stroke-linejoin="round"','fill="none"',`data-connect-interface-icon="${name}"`]) assert.ok(svg.includes(mark),name+' missing '+mark);
  }
  const paths = name=>[...icons.get(name).matchAll(/<path d="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(paths('sound')[0],paths('sound-off')[0],'same speaker silhouette');
  assert.notDeepEqual(paths('sound'),paths('sound-off'),'on and off remain visually distinct');
  assert.notDeepEqual(paths('back'),paths('close'));
});

test('chat, profile, gallery, invitations, music and calls use the same repeated controls', () => {
  const page=read('app/page.tsx');
  const profile=read('components/ConnectProfileMedia.tsx');
  const gallery=read('components/ConnectGalleryViewer.tsx');
  const music=read('components/ConnectMusicSystem.tsx');
  const audio=read('components/ConnectAudioCalls.tsx');
  const invitations=read('components/InvitationCodes.tsx');
  assert.match(page, /name === 'back' \|\| name === 'close'[^\n]*<ConnectInterfaceIcon name=\{name\} size=\{size\}/);
  assert.match(page, /onClick=\{cancel\} aria-label="Закрыть"><ConnectInterfaceIcon name="close"/);
  assert.match(page, /aria-label=\{`Убрать \$\{file\.name\}`\}><ConnectInterfaceIcon name="close"/);
  assert.match(page, /function ConnectSoundGlyph[\s\S]{1,160}<ConnectInterfaceIcon name=\{muted \? 'sound-off' : 'sound'\}/);
  assert.match(profile, /onClick=\{onBack\} aria-label="Вернуться в мой профиль"><ConnectInterfaceIcon name="back"/);
  assert.match(gallery, /name === 'close'[^\n]*<ConnectInterfaceIcon name="close"/);
  assert.match(audio, /name === 'speaker'[^\n]*<ConnectInterfaceIcon name="sound"/);
  assert.match(music, /name === 'volume' \|\| name === 'mute' \|\| name === 'close'[^\n]*<ConnectInterfaceIcon/);
  assert.match(music, /fill="currentColor" stroke="none"/, 'filled music Play remains');
  assert.match(invitations, /Закрыть <ConnectInterfaceIcon name="close"/);
});
