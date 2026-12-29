import type { PictureMode, Settings } from '../../core/types';

const MODES: ReadonlyArray<[PictureMode, string, string]> = [
  ['files', 'Separate files', 'Smallest .md'],
  ['embed', 'Inside the .md', 'One larger file'],
  ['none', 'Leave out', 'Text only'],
];

const TOGGLES = [
  ['compress', 'Compress pictures', 'Resize to 1600 px and re-encode'],
  ['vector', 'Capture drawn charts in PDFs', 'Save vector charts as pictures'],
  ['markers', 'PDF page markers', 'Add a hidden page-number line per page'],
] as const;

interface Props {
  settings: Settings;
  onChange: (change: Partial<Settings>) => void;
  hidden?: boolean;
}

export function SettingsPanel({ settings, onChange, hidden }: Props) {
  return (
    <section id="settings" className="settings" aria-label="Settings" hidden={hidden}>
      <fieldset>
        <legend>Pictures</legend>
        <div className="segmented">
          {MODES.map(([value, label, hint]) => (
            <label key={value}>
              <input
                type="radio"
                name="pics"
                value={value}
                checked={settings.pics === value}
                onChange={() => onChange({ pics: value })}
              />
              <span>{label}</span>
              <small>{hint}</small>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="toggles">
        {TOGGLES.map(([key, label, hint]) => (
          <label key={key} className="toggle">
            <span>
              {label}
              <small>{hint}</small>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={settings[key]}
              onChange={(event) => onChange({ [key]: event.target.checked })}
            />
          </label>
        ))}
      </div>
      <p className="hint">Picture changes apply at once. The others apply to the next conversion.</p>
    </section>
  );
}
