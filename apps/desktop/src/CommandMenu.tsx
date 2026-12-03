import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { Check, ChevronRight } from 'lucide-react';

export interface MenuCommand {
  id: string;
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  disabled?: boolean;
  checked?: boolean;
  run?(): void;
  children?: MenuCommand[];
}
interface Props {
  groups: MenuCommand[][];
  trigger: RefObject<HTMLButtonElement | null>;
  label: string;
  closeLabel: string;
  onClose(): void;
}
const buttonsIn = (panel: HTMLElement | null) => panel ? [...panel.querySelectorAll<HTMLButtonElement>(':scope > button:not(:disabled), :scope > .command-group > button:not(:disabled)')] : [];
const isMac = () => /Mac/.test(navigator.platform);
const displayShortcut = (shortcut: string) => isMac() ? shortcut.replace('Ctrl+Shift+', '⇧⌘').replace('Ctrl+', '⌘') : shortcut;

/** A transient command menu; both panels remain inside the viewport and share one dismissal layer. */
export function CommandMenu({ groups, trigger, label, closeLabel, onClose }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const submenu = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: 8, top: 35 });
  const [expanded, setExpanded] = useState<{ command: MenuCommand; anchor: HTMLButtonElement; keyboard: boolean } | null>(null);
  const [subPosition, setSubPosition] = useState({ left: 0, top: 0 });
  const close = () => { trigger.current?.focus(); onClose(); };

  useLayoutEffect(() => {
    const place = () => {
      const bounds = trigger.current?.getBoundingClientRect();
      if (!bounds) return;
      const width = root.current?.offsetWidth || 280;
      setPosition({ left: Math.max(8, Math.min(bounds.left, window.innerWidth - width - 8)), top: bounds.bottom + 4 });
      setExpanded(null);
    };
    place();
    buttonsIn(root.current)[0]?.focus();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [trigger]);

  useLayoutEffect(() => {
    if (!expanded || !submenu.current || !root.current) return;
    const parent = root.current.getBoundingClientRect();
    const anchor = expanded.anchor.getBoundingClientRect();
    const width = submenu.current.offsetWidth;
    const height = submenu.current.offsetHeight;
    const left = parent.right + width <= window.innerWidth - 8 ? parent.right - 1 : Math.max(8, parent.left - width + 1);
    setSubPosition({ left, top: Math.max(8, Math.min(anchor.top - 5, window.innerHeight - height - 8)) });
    if (expanded.keyboard) buttonsIn(submenu.current)[0]?.focus();
  }, [expanded]);

  function goBack() {
    expanded?.anchor.focus();
    setExpanded(null);
  }
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>, child: boolean) {
    const panel = child ? submenu.current : root.current;
    const items = buttonsIn(panel);
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault(); event.stopPropagation();
      if (!child) setExpanded(null);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    } else if (event.key === 'ArrowRight' && !child) {
      const command = groups.flat().find(item => item.id === items[index]?.dataset.command);
      if (command?.children) {
        event.preventDefault(); event.stopPropagation();
        setExpanded({ command, anchor: items[index], keyboard: true });
      }
    } else if (event.key === 'Escape' || (event.key === 'ArrowLeft' && child)) {
      event.preventDefault(); event.stopPropagation();
      if (expanded) goBack(); else close();
    } else if (event.key === 'Tab') {
      // Return to the trigger so normal browser Tab order can resume after dismissal.
      close();
    }
  }
  function row(command: MenuCommand, child = false) {
    const selected = !child && expanded?.command.id === command.id;
    return <button key={command.id} type="button" role={command.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={command.checked} aria-label={command.label} aria-keyshortcuts={command.shortcut?.replace('Ctrl', isMac() ? 'Meta' : 'Control')} data-command={command.id} tabIndex={-1} disabled={command.disabled} aria-haspopup={command.children ? 'menu' : undefined} aria-expanded={command.children ? selected : undefined} aria-controls={selected ? 'command-submenu' : undefined}
      onPointerEnter={event => {
        if (event.pointerType !== 'mouse' || command.disabled) return;
        event.currentTarget.focus({ preventScroll: true });
        if (!child) setExpanded(command.children ? { command, anchor: event.currentTarget, keyboard: false } : null);
      }}
      onClick={event => {
        if (command.children) setExpanded({ command, anchor: event.currentTarget, keyboard: true });
        else { close(); command.run?.(); }
      }}>
      <span className="command-icon" aria-hidden="true">{command.checked === undefined ? command.icon : command.checked ? <Check size={15} /> : null}</span>
      <span className="command-label">{command.label}</span>
      {command.shortcut && <kbd aria-hidden="true">{displayShortcut(command.shortcut)}</kbd>}
      {command.children && <ChevronRight className="command-chevron" size={14} aria-hidden="true" />}
    </button>;
  }
  return <>
    <button type="button" className="menu-scrim" tabIndex={-1} aria-label={closeLabel} onClick={close} />
    <div className="command-menu" id="command-menu" role="menu" aria-label={label} ref={root} style={{ left: position.left, top: position.top, maxHeight: `calc(100dvh - ${position.top + 8}px)` }} onKeyDown={event => onKeyDown(event, false)} onScroll={() => setExpanded(null)}>
      {groups.filter(group => group.length).map((group, index) => <div key={group[0].id} className="command-group" role="presentation">{index > 0 && <div className="command-menu-rule" role="separator" />}{group.map(command => row(command))}</div>)}
    </div>
    {expanded && <div className="command-menu command-submenu" id="command-submenu" role="menu" aria-label={expanded.command.label} ref={submenu} style={subPosition} onKeyDown={event => onKeyDown(event, true)}>{expanded.command.children?.map(command => row(command, true))}</div>}
  </>;
}
