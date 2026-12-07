import type { ReactNode } from "react";

interface SectionCardProps {
  title: string;
  children: ReactNode;
  className?: string;
  action?: ReactNode;
  titleClassName?: string;
  /** ページ内リンク（#id）の移動先にする場合のid（任意）。 */
  id?: string;
}

export function SectionCard({
  title,
  children,
  className = "",
  action,
  titleClassName = "text-base font-semibold text-on-surface",
  id,
}: SectionCardProps) {
  return (
    <section id={id} className={`${id ? "scroll-mt-20 " : ""}rounded-xl bg-surface-container-low p-4 shadow-e1 sm:p-5 ${className}`}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className={titleClassName}>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
