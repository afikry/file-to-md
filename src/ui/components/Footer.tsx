import { useState } from 'react';
import { Dialog } from './Dialog';
import { FormatsTable } from './FormatsTable';

export function Footer() {
  const [open, setOpen] = useState(false);
  return (
    <footer className="footer">
      <p>Nothing is uploaded. Only your settings are saved in this browser.</p>
      <button type="button" className="linkbtn" onClick={() => setOpen(true)}>
        Supported formats
      </button>
      {open && (
        <Dialog labelledBy="formats-title" className="wide" onClose={() => setOpen(false)}>
          <div className="dialog-head">
            <h2 id="formats-title">Supported formats</h2>
            <button type="button" className="btn" data-autofocus onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
          <FormatsTable />
          <p>
            Very large or scanned PDFs can take a while. Password-protected files must be unlocked
            first. Download .md follows the Pictures setting.
          </p>
        </Dialog>
      )}
    </footer>
  );
}
