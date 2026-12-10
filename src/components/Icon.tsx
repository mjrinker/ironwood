import type { CSSProperties } from 'react';
import type { IconType } from 'react-icons';
import {
  TbArchive,
  TbArchiveOff,
  TbArrowsLeftRight,
  TbArrowsSort,
  TbBarbell,
  TbBolt,
  TbCalendar,
  TbChartBar,
  TbCheck,
  TbChevronDown,
  TbChevronLeft,
  TbChevronRight,
  TbChevronUp,
  TbClock,
  TbCopy,
  TbDots,
  TbDownload,
  TbFilter,
  TbFolder,
  TbHeart,
  TbHome,
  TbInfoCircle,
  TbKey,
  TbLink,
  TbList,
  TbMenu2,
  TbNote,
  TbPalette,
  TbPencil,
  TbPlayerPlayFilled,
  TbPlus,
  TbRuler2,
  TbSearch,
  TbSettings,
  TbShare2,
  TbStopwatch,
  TbTrash,
  TbTrophy,
  TbUser,
  TbX,
} from 'react-icons/tb';

// One icon set (Tabler, via react-icons) so stroke weights and proportions match.
const ICONS = {
  home: TbHome,
  dumbbell: TbBarbell,
  user: TbUser,
  plus: TbPlus,
  key: TbKey,
  back: TbChevronLeft,
  down: TbChevronDown,
  right: TbChevronRight,
  up: TbChevronUp,
  more: TbDots,
  check: TbCheck,
  x: TbX,
  search: TbSearch,
  timer: TbStopwatch,
  clock: TbClock,
  trophy: TbTrophy,
  trash: TbTrash,
  edit: TbPencil,
  copy: TbCopy,
  folder: TbFolder,
  calendar: TbCalendar,
  chart: TbChartBar,
  ruler: TbRuler2,
  gear: TbSettings,
  heart: TbHeart,
  share: TbShare2,
  list: TbList,
  link: TbLink,
  swap: TbArrowsLeftRight,
  reorder: TbMenu2,
  sort: TbArrowsSort,
  archive: TbArchive,
  unarchive: TbArchiveOff,
  note: TbNote,
  play: TbPlayerPlayFilled,
  bolt: TbBolt,
  download: TbDownload,
  filter: TbFilter,
  info: TbInfoCircle,
  palette: TbPalette,
} satisfies Record<string, IconType>;

export type IconName = keyof typeof ICONS;

export function Icon({
  name,
  size = 22,
  stroke = 1.9,
  style,
  className,
}: {
  name: IconName;
  size?: number;
  stroke?: number;
  style?: CSSProperties;
  className?: string;
}) {
  const C = ICONS[name];
  return <C size={size} strokeWidth={stroke} style={{ flexShrink: 0, ...style }} className={className} aria-hidden />;
}
