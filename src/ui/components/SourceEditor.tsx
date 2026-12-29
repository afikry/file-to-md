interface Props {
  value: string;
  onChange: (value: string) => void;
}

export function SourceEditor({ value, onChange }: Props) {
  return (
    <textarea
      className="source"
      aria-label="Markdown source (editable)"
      spellCheck={false}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}
