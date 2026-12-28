import { Children, Fragment, type ReactNode } from 'react';
import { splitImportant } from '@/lib/highlight';

/** In đậm tiền, km, biển số, mã đơn, ngày giờ, số lượng và phần đặt trong **...** của một câu. */
export default function Highlight({
  children,
  className = 'font-bold text-[#141419]',
}: {
  children: ReactNode;
  className?: string;
}) {
  // JSX cắt câu thành nhiều mẩu ("Còn ", 3, " xe"), phải nối lại mới nhận ra "3 xe"
  const nodes: ReactNode[] = [];
  Children.toArray(children).forEach((node) => {
    const last = nodes.length - 1;
    const text = typeof node === 'number' ? String(node) : node;
    if (typeof text === 'string' && typeof nodes[last] === 'string') nodes[last] += text;
    else nodes.push(text);
  });

  return (
    <>
      {nodes.map((node, i) => (
        <Fragment key={i}>
          {typeof node === 'string'
            ? splitImportant(node).map((part, j) =>
                part.important ? (
                  <strong key={j} className={className}>
                    {part.text}
                  </strong>
                ) : (
                  part.text
                ),
              )
            : node}
        </Fragment>
      ))}
    </>
  );
}
