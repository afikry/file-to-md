/** Always mounted so screen readers notice new text. */
export function Toast({ message }: { message: string }) {
  return (
    <div className={message ? 'toast on' : 'toast'} role="status">
      {message}
    </div>
  );
}
