import type { DoneFile, PictureMode } from '../../core/types';
import { useAssetUrls } from '../state/useAssetUrls';
import { ExportActions } from './ExportActions';
import { Gallery } from './Gallery';
import { NotesList } from './NotesList';
import { Preview } from './Preview';
import { SourceEditor } from './SourceEditor';
import { StatsBar } from './StatsBar';
import { Tabs, type TabId } from './Tabs';

interface Props {
  file: DoneFile;
  mode: PictureMode;
  tab: TabId;
  onTab: (tab: TabId) => void;
  onEdit: (id: string, markdown: string) => void;
  onConvertAgain: () => void;
  onToast: (message: string) => void;
}

export function DoneView(props: Props) {
  const { file, mode, tab, onTab, onEdit, onConvertAgain, onToast } = props;
  const { assets } = file.result;
  const urls = useAssetUrls(assets);
  const panel = (id: TabId) => ({
    id: `panel-${id}`,
    role: 'tabpanel',
    'aria-labelledby': `tab-${id}`,
    hidden: tab !== id,
    className: `panel panel-${id}`,
  });

  return (
    <>
      <div className="toolbar">
        <Tabs active={tab} onChange={onTab} pictureCount={assets.length} />
        <ExportActions file={file} mode={mode} onToast={onToast} />
      </div>
      <StatsBar file={file} mode={mode} onConvertAgain={onConvertAgain} />
      <NotesList notes={file.notes} />
      <div {...panel('preview')} tabIndex={0}>
        {tab === 'preview' && <Preview markdown={file.markdown} urls={urls} mode={mode} />}
      </div>
      <div {...panel('source')}>
        {tab === 'source' && (
          <SourceEditor value={file.markdown} onChange={(text) => onEdit(file.id, text)} />
        )}
      </div>
      <div {...panel('pictures')} tabIndex={0}>
        {tab === 'pictures' && urls && <Gallery assets={assets} urls={urls} />}
      </div>
    </>
  );
}
