import { useId, type InputHTMLAttributes, type Ref, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

/** Classes d'un champ de saisie : 16 px sur téléphone (pas de zoom automatique sur iPhone), 15 px au-delà. */
export const inputClass =
  "min-h-control w-full rounded-control border border-hairline-strong bg-surface-2 px-3 text-[16px] text-fg placeholder:text-subtle focus:border-accent-ink focus:outline-none focus:ring-1 focus:ring-accent-ink md:text-body disabled:opacity-50";

/** Un champ avec son libellé, son aide et son erreur. `children` reçoit l'id à poser sur la saisie. */
export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (id: string, describedBy: string | undefined) => ReactNode }) {
  const id = useId();
  const note = error ? `${id}-e` : hint ? `${id}-h` : undefined;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-small font-medium text-muted">{label}</label>
      {children(id, note)}
      {error ? <p id={`${id}-e`} role="alert" className="text-small text-danger">{error}</p> : hint ? <p id={`${id}-h`} className="text-small text-subtle">{hint}</p> : null}
    </div>
  );
}

export function Input({ className = "", ...rest }: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <input className={`${inputClass} ${className}`} {...rest} />;
}
export function Select({ className = "", ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={`${inputClass} ${className}`} {...rest} />;
}
export function Textarea({ className = "", ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`${inputClass} py-2 ${className}`} {...rest} />;
}
