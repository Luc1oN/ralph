import * as React from "react";
import { cn } from "@/lib/utils";

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("mb-2 block text-[13px] font-medium text-muted-foreground", className)} {...props} />;
}

export function Field({
  label,
  hint,
  children,
  className,
  htmlFor,
}: {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  htmlFor?: string;
}) {
  const auto = React.useId();
  const labelId = `${auto}-label`;
  const hintId = hint ? `${auto}-hint` : undefined;
  // A single text input gets a real <label for>; anything else (chips, steppers) is a named group.
  const only = React.Children.count(children) === 1 && React.isValidElement(children) ? children : null;
  const isText = only && (only.type === Input || only.type === Textarea || only.type === "input");
  const inputId = htmlFor ?? (isText ? ((only.props as { id?: string }).id ?? `${auto}-input`) : undefined);
  const body = isText
    ? React.cloneElement(only as React.ReactElement<{ id?: string; "aria-describedby"?: string }>, {
        id: inputId,
        "aria-describedby": hintId,
      })
    : children;
  return (
    <div className={cn("mb-5", className)}>
      {label && (
        <Label id={labelId} htmlFor={inputId}>
          {label}
        </Label>
      )}
      {isText || !label ? body : <div role="group" aria-labelledby={labelId} aria-describedby={hintId}>{body}</div>}
      {hint && (
        <p id={hintId} className="mt-1.5 text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

const inputBase =
  "w-full rounded-2xl border border-input bg-card px-4 text-[16px] text-foreground placeholder:text-subtle-foreground transition-colors focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/10 disabled:opacity-60";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => <input ref={ref} className={cn(inputBase, "h-12", className)} {...props} />,
);
Input.displayName = "Input";

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => (
    <textarea ref={ref} className={cn(inputBase, "min-h-[88px] resize-none py-3 leading-relaxed", className)} {...props} />
  ),
);
Textarea.displayName = "Textarea";

export function FormError({ children }: { children?: React.ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="mb-4 rounded-2xl bg-clay-soft px-4 py-3 text-sm text-clay">
      {children}
    </p>
  );
}
