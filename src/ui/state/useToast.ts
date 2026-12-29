import { useCallback, useEffect, useState } from 'react';

interface ToastMessage {
  readonly text: string;
  readonly id: number;
}

export function useToast(duration = 5000) {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const show = useCallback((text: string) => {
    setToast((current) => ({ text, id: (current?.id ?? 0) + 1 }));
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), duration);
    return () => clearTimeout(timer);
  }, [toast, duration]);
  return { message: toast?.text ?? '', show };
}
