import { Armchair, Banknote, Bike, CookingPot, Droplets, Hand, Martini, Package, SprayCan, Tag, type LucideIcon } from "lucide-react";
import { Icon } from "./Icon";

const ICONS: Record<string, LucideIcon> = {
  Caisse: Banknote,
  Salle: Armchair,
  Stock: Package,
  Hygiène: SprayCan,
  Cuisine: CookingPot,
  Bar: Martini,
  Livraison: Bike,
  Plonge: Droplets,
  Accueil: Hand,
};

/** Icône Lucide d'une catégorie de tâche (une catégorie propre au resto, inconnue ici, a une étiquette). Remplace les emojis. */
export function CategoryIcon({ category, size = 18, className }: { category: string; size?: number; className?: string }) {
  return <Icon icon={ICONS[category] ?? Tag} size={size} className={className} />;
}
