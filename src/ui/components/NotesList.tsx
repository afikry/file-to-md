export function NotesList({ notes }: { notes: readonly string[] }) {
  if (!notes.length) return null;
  // Focusable because a long list scrolls.
  return (
    <ul className="notes" aria-label="Notes about this file" tabIndex={0}>
      {notes.map((note) => (
        <li key={note}>{note}</li>
      ))}
    </ul>
  );
}
