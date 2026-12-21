"""Build an ad-hoc signed macOS bundle for personal use on this Mac."""
import json
import platform
import os
import plistlib
import shutil
import subprocess
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
identity = os.environ.get('LINGORA_SIGN_IDENTITY') or '-'
out = root / 'out'
out.mkdir(exist_ok=True)
electron = root / 'node_modules/electron/dist'
if not (electron / 'Electron.app').exists():
    subprocess.run(['node','node_modules/electron/install.js'], check=True, cwd=root)
meta = json.loads((root / 'package.json').read_text())

def add_widget(contents, version):
    name = 'LingoraDaily'
    extension = contents / 'PlugIns' / (name + '.appex')
    target = extension / 'Contents'
    (target / 'MacOS').mkdir(parents=True)
    (target / 'Resources').mkdir()
    info = {
        'CFBundleName': name,
        'CFBundleDisplayName': 'Lingora · Daily English',
        'CFBundleExecutable': name,
        'CFBundleInfoDictionaryVersion': '6.0',
        'CFBundleIdentifier': 'local.lingora.desktop.daily',
        'CFBundlePackageType': 'XPC!',
        'CFBundleDevelopmentRegion': 'en',
        'CFBundleShortVersionString': version,
        'CFBundleVersion': version,
        'CFBundleSupportedPlatforms': ['MacOSX'],
        'LSMinimumSystemVersion': '14.0',
        'NSExtension': {'NSExtensionPointIdentifier': 'com.apple.widgetkit-extension'}
    }
    (target / 'Info.plist').write_bytes(plistlib.dumps(info))
    # The WidgetKit gallery and Services menu are localized by macOS.
    for code in ['en','zh-Hans']:
        folder = target / 'Resources' / (code+'.lproj')
        folder.mkdir()
        entries = {
            'Open Lingora to generate today’s lesson':'打开语屿生成今日词句', 'Lingora':'语屿', 'Sentence of the day':'每日一句',
            'Lingora · Daily English':'语屿 · 每日英语', 'Save word':'收藏单词', 'Save sentence':'收藏句子',
            'Learn a word and a sentence every day.':'每天学一个单词和一句地道表达。'
        }
        (folder / 'Localizable.strings').write_bytes(plistlib.dumps({
            en: (zh if code == 'zh-Hans' else en) for en, zh in entries.items()
        },fmt=plistlib.FMT_BINARY))
    subprocess.run(['xcrun', 'swiftc', '-parse-as-library', '-application-extension',
                    '-target', platform.machine() + '-apple-macos14.0',
                    root / 'widget/Daily.swift', '-o', target / 'MacOS' / name], check=True)
    subprocess.run(['codesign', '--force', '--sign', identity, '--timestamp=none',
                    '--entitlements', root / 'widget/LingoraDaily.entitlements', extension], check=True)


with tempfile.TemporaryDirectory(dir=out) as tmp:
    bundle = Path(tmp) / 'Lingora.app'
    subprocess.run(['ditto', electron / 'Electron.app', bundle], check=True)
    contents = bundle / 'Contents'
    plist = contents / 'Info.plist'
    info = plistlib.loads(plist.read_bytes())
    info.update(CFBundleName='Lingora', CFBundleDisplayName='Lingora',
                CFBundleExecutable='Lingora', CFBundleIdentifier='local.lingora.desktop',
                CFBundleShortVersionString=meta['version'], CFBundleVersion=meta['version'],
                LSApplicationCategoryType='public.app-category.education', CFBundleIconFile='Lingora.icns')
    info['CFBundleURLTypes'] = [{'CFBundleURLName': 'local.lingora.desktop', 'CFBundleURLSchemes': ['lingora']}]
    info['NSServices'] = [{
        'NSMenuItem': {'default':'Look Up or Translate with Lingora','zh-Hans':'用语屿查词或翻译','zh_CN':'用语屿查词或翻译'},
        'NSMessage':'lingoraSelection',
        'NSPortName':'Lingora',
        'NSSendTypes':['public.utf8-plain-text', 'NSStringPboardType'],
        'NSRequiredContext': {}
    }]
    info.pop('ElectronAsarIntegrity', None)
    plist.write_bytes(plistlib.dumps(info))
    (contents / 'MacOS/Electron').rename(contents / 'MacOS/Lingora')
    resources = contents / 'Resources'
    (resources / 'default_app.asar').unlink(missing_ok=True)
    shutil.copy2(root / 'resources/Lingora.icns', resources)
    app = resources / 'app'
    app.mkdir()
    (app / 'package.json').write_text(json.dumps({k:meta[k] for k in ('name','productName','main','version','type')}))
    for name in ['build','dist','node_modules/ts-fsrs','node_modules/@openai/codex-sdk']:
        shutil.copytree(root/name, app/name, ignore=shutil.ignore_patterns('node_modules','*.map'))
    (app / 'resources').mkdir()
    for name in ['dictionary.db','ECDICT-LICENSE.txt','codex-run']:
        shutil.copy2(root / 'resources' / name, app / 'resources')
    for name in ['LICENSE', 'LICENSES.chromium.html']:
        shutil.copy2(electron / name, app / 'resources')
    for name in ['react', 'react-dom', 'scheduler','lucide-react']:
        base = root / 'node_modules'
        if name == 'scheduler':
            # Resolve this transitive dependency from react-dom without assuming pnpm hoisting.
            location = subprocess.check_output(['node', '-p', "require.resolve('scheduler', {paths: [require.resolve('react-dom')]})"], cwd=root, text=True)
            base = Path(location.strip()).parent.parent
        shutil.copy2(base/name/'LICENSE',app/'resources'/(name+'-LICENSE'))
    subprocess.run(['codesign','--deep','--force','--sign',identity,'--timestamp=none',bundle], check=True)
    # Sign the extension separately so the outer signature preserves its sandbox entitlement.
    add_widget(contents, meta['version'])
    subprocess.run(['sh',root/'scripts/desktop-card.sh'],check=True)
    helpers = contents / 'Helpers'
    helpers.mkdir(exist_ok=True)
    subprocess.run(['xcrun', 'clang++', '-std=c++17', '-fobjc-arc', '-framework', 'AppKit',
                    root / 'native/ChromeHost.mm', '-o', helpers / 'LingoraChrome'], check=True)
    subprocess.run(['codesign','--force','--sign',identity,'--timestamp=none',helpers/'LingoraChrome'],check=True)
    shutil.copy2(out / 'LingoraCard', helpers)
    subprocess.run(['codesign','--force','--sign',identity,'--timestamp=none',helpers/'LingoraCard'],check=True)
    subprocess.run(['codesign','--force','--sign',identity,'--timestamp=none',bundle], check=True)
    subprocess.run(['codesign','--verify','--deep','--strict',bundle], check=True)
    target = out / 'Lingora.app'
    if target.exists():
        target.rename(Path(tmp) / 'previous.app')
    bundle.rename(target)
    print(target)
