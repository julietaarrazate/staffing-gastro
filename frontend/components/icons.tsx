/**
 * Iconografía de Oído: set oficial de **Lucide** (rounded, minimalista).
 * Se re-exporta bajo los nombres históricos para no tocar los imports de las
 * pantallas. Todos heredan el color con `currentColor`, tamaño con `size` y
 * trazo 1.75. `StarIcon` admite `filled` para el rating.
 */
import type { ComponentType } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Award,
  Bell,
  Bike,
  Bookmark,
  Briefcase,
  Building2,
  Calendar,
  CalendarPlus,
  Camera,
  Eye,
  EyeOff,
  Car,
  FileText,
  FlaskConical,
  Check,
  CheckCheck,
  CheckCircle2,
  ChefHat,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Coffee,
  Copy,
  CreditCard,
  Download,
  Flame,
  Footprints,
  HandPlatter,
  Heart,
  Home,
  type LucideProps,
  LogOut,
  MapPin,
  Medal,
  MessageCircle,
  Navigation,
  Mic,
  MicOff,
  Pencil,
  Settings,
  Minus, Plus,
  Printer,
  Route,
  Scale,
  Search,
  Share,
  Share2,
  Smartphone,
  SquarePlus,
  EllipsisVertical,
  Shield,
  Sparkles,
  createLucideIcon,
  Star,
  Sun,
  Moon,
  Monitor,
  Trash2,
  Upload,
  User,
  Users,
  Utensils,
  Wallet,
  Wine,
  X,
  XCircle,
  Zap,
  Coins,
  Globe,
  LocateFixed,
  Shirt,
  Sunset,
  ChartLine,
  IdCard,
  KeyRound,
  Mail,
  Phone,
  RefreshCw,
  Repeat,
  ScrollText,
  Store,
  TrendingUp,
  UserCheck,
  UserX,
  Wrench,
} from "lucide-react";

export type IconProps = LucideProps & { size?: number; filled?: boolean };

function make(LucideIcon: ComponentType<LucideProps>) {
  function Icon({ size = 20, strokeWidth = 1.75, filled, ...props }: IconProps) {
    return (
      <LucideIcon
        size={size}
        strokeWidth={strokeWidth}
        fill={filled ? "currentColor" : "none"}
        {...props}
      />
    );
  }
  return Icon;
}

export const BoltIcon = make(Zap);
export const BookmarkIcon = make(Bookmark);
export const MapPinIcon = make(MapPin);
export const SearchIcon = make(Search);
export const MessageIcon = make(MessageCircle);
export const MicIcon = make(Mic);
export const MicOffIcon = make(MicOff);
export const BellIcon = make(Bell);
export const StarIcon = make(Star);
export const SunIcon = make(Sun);
export const SunsetIcon = make(Sunset);
export const ShirtIcon = make(Shirt);
export const CoinsIcon = make(Coins);
export const MoonIcon = make(Moon);
export const MonitorIcon = make(Monitor);
export const CheckIcon = make(Check);
export const CheckCheckIcon = make(CheckCheck);
export const CheckCircleIcon = make(CheckCircle2);
export const PlusIcon = make(Plus);
export const MinusIcon = make(Minus);
export const TrashIcon = make(Trash2);
export const ClockIcon = make(Clock);
export const CalendarIcon = make(Calendar);
export const CalendarPlusIcon = make(CalendarPlus);
export const UserIcon = make(User);
export const UsersIcon = make(Users);
export const UtensilsIcon = make(Utensils);
export const WalletIcon = make(Wallet);
export const FlameIcon = make(Flame);
export const RouteIcon = make(Route);
/** «Cómo llegar»: la flecha de navegación (la ruta con dos puntos parecía un filtro). */
export const NavigationIcon = make(Navigation);
/** Mozo/a: la bandeja con la mano. */
export const BandejaIcon = make(HandPlatter);
export const ScaleIcon = make(Scale);
export const ShieldIcon = make(Shield);
export const ChevronDownIcon = make(ChevronDown);
export const ChevronLeftIcon = make(ChevronLeft);
export const ChevronRightIcon = make(ChevronRight);
export const ClipboardIcon = make(ClipboardList);
export const BriefcaseIcon = make(Briefcase);
export const BuildingIcon = make(Building2);
export const LogOutIcon = make(LogOut);
export const HomeIcon = make(Home);
export const CoffeeIcon = make(Coffee);
export const GlassIcon = make(Wine);
export const ChefHatIcon = make(ChefHat);
export const CameraIcon = make(Camera);
export const EyeIcon = make(Eye);
export const EyeOffIcon = make(EyeOff);
export const CloseIcon = make(X);
export const FootprintsIcon = make(Footprints);
export const BikeIcon = make(Bike);
export const CarIcon = make(Car);
export const AwardIcon = make(Award);
export const MedalIcon = make(Medal);
export const XCircleIcon = make(XCircle);
export const CreditCardIcon = make(CreditCard);
export const AlertTriangleIcon = make(AlertTriangle);
export const SparklesIcon = make(Sparkles);
/** La oreja: el ícono del asistente («¿Qué necesitás?», /assistant). Dibujo
 *  propio, de trazo como el resto del set (24×24, 1,75, `currentColor`). Las
 *  estrellitas (`SparklesIcon`) quedan para «destacado», no para el asistente. */
export const OrejaIcon = make(
  createLucideIcon("Oreja", [
    ["path", { d: "M5.5 11.5v-1.8a6.5 6.5 0 0 1 13 0c0 3.3-1.7 4.6-3.2 6.1-1 1-1.6 1.9-1.6 3.1a3.4 3.4 0 0 1-6.6 1", key: "borde" }],
    ["path", { d: "M9.6 11.2v-1.3a2.9 2.9 0 0 1 5.8 0c0 1.5-1 2.1-1.9 3", key: "pliegue" }],
  ]),
);
export const ShareIcon = make(Share2);
/** El botón "Compartir" de Safari (cuadrado con flecha): para explicar
 *  cómo agregar Oído a la pantalla de inicio del iPhone. */
export const IosShareIcon = make(Share);
export const SquarePlusIcon = make(SquarePlus);
/** El menú de tres puntos de Chrome en Android. */
export const MoreVerticalIcon = make(EllipsisVertical);
export const SmartphoneIcon = make(Smartphone);
export const CopyIcon = make(Copy);
export const FileTextIcon = make(FileText);
export const FlaskIcon = make(FlaskConical);
export const UploadIcon = make(Upload);
export const DownloadIcon = make(Download);
export const PrinterIcon = make(Printer);
export const PencilIcon = make(Pencil);
export const HeartIcon = make(Heart);
export const SettingsIcon = make(Settings);
export const GlobeIcon = make(Globe);
export const LocateIcon = make(LocateFixed);
// Las secciones y los renglones de Administración.
export const ActivityIcon = make(Activity);
export const ArrowRightIcon = make(ArrowRight);
export const ChartIcon = make(ChartLine);
export const IdCardIcon = make(IdCard);
export const KeyIcon = make(KeyRound);
export const MailIcon = make(Mail);
export const PhoneIcon = make(Phone);
export const RefreshIcon = make(RefreshCw);
export const RegistroIcon = make(ScrollText);
export const StoreIcon = make(Store);
export const TrendingUpIcon = make(TrendingUp);
export const UserXIcon = make(UserX);
export const UserCheckIcon = make(UserCheck);
export const RepeatIcon = make(Repeat);
export const WrenchIcon = make(Wrench);
