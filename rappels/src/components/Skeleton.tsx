/**
 * Squelette de chargement : des cartes grises qui pulsent doucement (remplace les roues qui tournent).
 * Les hauteurs ressemblent aux vraies cartes : pas de saut de mise en page quand le contenu arrive.
 */
export function Skeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Chargement" className="skeleton space-y-3 pt-2">
      <div className="h-10 w-24 rounded-control bg-surface-2" />
      <div className="h-[2.1rem] w-48 rounded-control bg-surface-2" />
      <div className="mt-4 h-[148px] rounded-card bg-surface-2" />
      <div className="h-[92px] rounded-card bg-surface-2" />
      <div className="h-[92px] rounded-card bg-surface-2" />
      <div className="h-[92px] rounded-card bg-surface-2" />
    </div>
  );
}
