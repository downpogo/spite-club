import { X } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { createPortal } from "react-dom";

type Toast = { id: string; message: string; target?: HTMLElement };
type ToastContextValue = { error: (message: string, target?: HTMLElement) => void };

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const dismiss = useCallback((id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);
  const value = useMemo(
    () => ({
      error: (message: string, target?: HTMLElement) => {
        const id = crypto.randomUUID();
        setToasts((current) => [...current, { id, message, target }]);
      },
    }),
    [],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-viewport" aria-label="Notifications">
        {toasts
          .filter((toast) => !toast.target)
          .map((toast) => (
            <ToastItem key={toast.id} toast={toast} onDismiss={dismiss} />
          ))}
      </div>
      {toasts.map((toast) =>
        toast.target
          ? createPortal(<ToastItem toast={toast} onDismiss={dismiss} />, toast.target, toast.id)
          : null,
      )}
    </ToastContext.Provider>
  );
}

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: (id: string) => void }) {
  useEffect(() => {
    const timer = window.setTimeout(() => onDismiss(toast.id), 6000);
    return () => window.clearTimeout(timer);
  }, [onDismiss, toast.id]);

  return (
    <div className="toast" role="alert">
      <p>{toast.message}</p>
      <button type="button" aria-label="Dismiss notification" onClick={() => onDismiss(toast.id)}>
        <X aria-hidden="true" />
      </button>
    </div>
  );
}

export function useToast() {
  const context = useContext(ToastContext);

  if (!context) {
    throw new Error("useToast must be used inside ToastProvider.");
  }

  return context;
}

export function useFailureToast(error: unknown, fallback: string) {
  const toast = useToast();

  useEffect(() => {
    if (error) {
      toast.error(fallback);
    }
  }, [error, fallback, toast]);
}
