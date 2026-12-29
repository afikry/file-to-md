import { useState } from 'react';
import { AddBar } from './components/AddBar';
import { Announcer } from './components/Announcer';
import { ConfirmDialog, type ConfirmRequest } from './components/ConfirmDialog';
import { DropZone } from './components/DropZone';
import { FileQueue } from './components/FileQueue';
import { Footer } from './components/Footer';
import { OutputPanel } from './components/OutputPanel';
import { SettingsPanel } from './components/SettingsPanel';
import type { TabId } from './components/Tabs';
import { Toast } from './components/Toast';
import { TopBar } from './components/TopBar';
import { UpdateBanner } from './components/UpdateBanner';
import { makeSampleFile } from './sample';
import { useConverter } from './state/useConverter';
import { useFileActions } from './state/useFileActions';
import { useFileIntake } from './state/useFileIntake';
import { useFocusRescue } from './state/useFocusRescue';
import { useSettings } from './state/useSettings';
import { useTheme } from './state/useTheme';
import { useToast } from './state/useToast';

export function App() {
  const [settings, changeSettings] = useSettings();
  const [theme, setTheme] = useTheme();
  const converter = useConverter(settings, makeSampleFile);
  const toast = useToast();
  const over = useFileIntake(converter.add);
  useFocusRescue();
  const [tab, setTab] = useState<TabId>('preview');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const actions = useFileActions(converter, setConfirm, toast.show);
  const { files, selected } = converter;
  const compact = files.some((f) => !f.isSample);

  return (
    <div className={compact ? 'app compact' : 'app'}>
      <a className="skip" href="#main">
        Skip to the converter
      </a>
      <TopBar theme={theme} onTheme={setTheme} />
      <UpdateBanner />
      <main id="main" tabIndex={-1}>
        {compact ? (
          <>
            <AddBar
              onFiles={converter.add}
              settingsOpen={settingsOpen}
              onToggleSettings={() => setSettingsOpen((open) => !open)}
            />
            <SettingsPanel settings={settings} onChange={changeSettings} hidden={!settingsOpen} />
          </>
        ) : (
          <div className="intake">
            <DropZone over={over} onFiles={converter.add} />
            <SettingsPanel settings={settings} onChange={changeSettings} />
          </div>
        )}
        {files.length > 0 && (
          <div className="workspace" data-nosnippet>
            <FileQueue
              files={files}
              selectedId={selected?.id}
              mode={settings.pics}
              onSelect={converter.select}
              onRemove={actions.remove}
              onStop={actions.stop}
              onClear={actions.clear}
              onToast={toast.show}
            />
            <OutputPanel
              file={selected}
              mode={settings.pics}
              tab={tab}
              onTab={setTab}
              onEdit={converter.edit}
              onConvertAgain={actions.convertAgain}
              onToast={toast.show}
            />
          </div>
        )}
      </main>
      <Footer />
      {over && compact && (
        <div className="drop-overlay" aria-hidden="true">
          <p>Drop to add files</p>
        </div>
      )}
      {confirm && <ConfirmDialog {...confirm} onCancel={() => setConfirm(null)} />}
      <Toast message={toast.message} />
      <Announcer files={files} />
    </div>
  );
}
