import type { ReactNode } from "react";

/** Says what is not there and what to do about it. */
export function EmptyState({
  icon,
  title,
  text,
  children,
}: {
  icon?: ReactNode;
  title?: string;
  text: string;
  children?: ReactNode;
}) {
  return (
    <div className="grid justify-items-center gap-2.5 px-2.5 py-11 text-center text-ink-soft">
      {icon}
      {title && <h2 className="disp text-xl text-ink uppercase">{title}</h2>}
      <p className="max-w-xs text-pretty">{text}</p>
      {children && (
        <div className="mt-2 flex flex-wrap justify-center gap-3 text-ink">
          {children}
        </div>
      )}
    </div>
  );
}
