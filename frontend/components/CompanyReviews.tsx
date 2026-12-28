"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { PublicReview } from "@/lib/types";
import { formatReviewDate } from "@/lib/datetime";
import { Estrellas } from "@/components/profile/ProfileParts";

/**
 * Lo que dijeron de un comercio quienes trabajaron ahí, en su página pública:
 * el espejo de `WorkerReviews` (`GET /reviews/companies/{id}`, más nuevas
 * primero). La sección entera aparece recién cuando hay alguna reseña: el
 * promedio ya está arriba, y un comercio nuevo se presenta como «Nuevo».
 */
export default function CompanyReviews({ companyId, className = "" }: { companyId: string; className?: string }) {
  const { token } = useAuth();
  const [reviews, setReviews] = useState<PublicReview[]>([]);

  useEffect(() => {
    if (!token) return;
    let vigente = true;
    api
      .get<PublicReview[]>(`/reviews/companies/${companyId}`, token)
      .then((data) => vigente && setReviews(data))
      // Sin reseñas a la vista la página sigue sirviendo: el promedio está arriba.
      .catch(() => {});
    return () => {
      vigente = false;
    };
  }, [token, companyId]);

  if (reviews.length === 0) return null;

  return (
    <section aria-labelledby="resenas" className={className}>
      <h2 id="resenas" className="px-1 text-caption font-semibold text-ink-soft">
        Reseñas
      </h2>
      <ul className="mt-2 flex flex-col gap-3">
        {reviews.map((review) => (
          <li key={review.id} className="caja-suave p-4">
            {review.comment && (
              <p className="mb-2 break-words text-sm font-semibold leading-snug text-ink">«{review.comment}»</p>
            )}
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-ink-soft">
              <Estrellas valor={review.rating} size={14} />
              {formatReviewDate(review.created_at)}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
