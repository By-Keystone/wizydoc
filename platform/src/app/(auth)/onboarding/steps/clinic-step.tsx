"use client";

import { Input, Select } from "@/components/common/form";
import { Button } from "@/components/ui/button";
import { useFocusFirstInvalid } from "@/hooks/useFocusFirstInvalid";
import { createClinicAction } from "@/lib/actions/onboarding/create-clinic.action";
import { type FieldErrors, fieldError } from "@/lib/actions/types";
import type { ClinicFields } from "@/lib/onboarding/clinic";
import {
  CREATE_CLINIC_ERROR,
  SPECIALTIES_LOAD_ERROR,
} from "@/lib/onboarding/messages";
import { Loader2 } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow, useRouter } from "next/navigation";
import {
  type FormEvent,
  useEffect,
  useRef,
  useState,
  useTransition,
} from "react";

// El borrador sobrevive a «Atrás» y vuelta, sólo en esta pestaña (D-14). Va
// por cuenta, para que otra persona que entre en la misma pestaña no lo vea.
const draftKey = (accountId: string) => `onboarding-clinic-draft:${accountId}`;
const FIELDS = ["name", "address", "specialty"] as const;

interface Draft {
  name: string;
  address: string;
  specialty: string;
  /** La sugerencia que se mostró: si `name` es igual, el médico no la editó. */
  suggestion: string;
}

// `sessionStorage` puede no existir o fallar (navegación privada): el paso
// funciona igual, sin borrador.
function readDraft(key: string): Draft | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Draft) : null;
  } catch {
    return null;
  }
}

function writeDraft(key: string, draft: Draft | null) {
  try {
    if (draft) window.sessionStorage.setItem(key, JSON.stringify(draft));
    else window.sessionStorage.removeItem(key);
  } catch {
    // Sin borrador: lo escrito se pierde sólo si sale del paso.
  }
}

interface Props {
  accountId: string;
  /** El nombre sugerido con los datos guardados (D-13); vacío si no hay. */
  suggestedName: string;
  /**
   * La lista fija de especialidades; `null` si no cargó
   * (docs/features/especialidades-serverless/plan.md, D-1).
   */
  specialties: string[] | null;
}

/** Paso 3 del onboarding (D-12 a D-16 de docs/features/onboarding-por-pasos/plan.md). */
export function ClinicStep({ accountId, suggestedName, specialties }: Props) {
  const key = draftKey(accountId);
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<ClinicFields>>();
  const [submitError, setSubmitError] = useState<string>();
  const [isPending, startTransition] = useTransition();

  useFocusFirstInvalid(formRef, fieldErrors);

  // Se recupera el borrador después de montar, porque el servidor no ve
  // `sessionStorage`. Un nombre que el médico editó gana a la sugerencia nueva.
  useEffect(() => {
    const form = formRef.current;
    const draft = readDraft(key);
    if (!form || !draft) return;
    // Un nombre vacío no es una edición: se vuelve a sugerir, como en el mockup.
    const keepsEditedName =
      draft.name !== "" && draft.name !== draft.suggestion;
    const values = {
      name: keepsEditedName ? draft.name : suggestedName,
      address: draft.address,
      specialty: draft.specialty,
    };
    for (const field of FIELDS) {
      const input = form.elements.namedItem(field);
      if (
        input instanceof HTMLInputElement ||
        input instanceof HTMLSelectElement
      ) {
        input.value = values[field];
      }
    }
  }, [key, suggestedName]);

  function saveDraft() {
    const form = formRef.current;
    // Mientras crea no se guarda: si sale bien, el borrador ya no sirve.
    if (!form || isPending) return;
    const data = new FormData(form);
    writeDraft(key, {
      name: String(data.get("name") ?? ""),
      address: String(data.get("address") ?? ""),
      // Sin la lista no hay campo: se conserva la que ya estaba elegida.
      specialty: specialties
        ? String(data.get("specialty") ?? "")
        : (readDraft(key)?.specialty ?? ""),
      suggestion: suggestedName,
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending) return;
    setSubmitError(undefined);
    setFieldErrors(undefined);
    const formData = new FormData(event.currentTarget);

    startTransition(async () => {
      try {
        // Con la sesión vencida, la action redirige a `/login` y el borrador
        // queda guardado para cuando vuelva.
        const state = await createClinicAction(formData);
        if (state.status === "success") {
          writeDraft(key, null);
          router.replace("/onboarding");
          return;
        }
        if (state.status !== "error") return;
        if (state.fieldErrors) setFieldErrors({ ...state.fieldErrors });
        else setSubmitError(state.message);
      } catch (error) {
        unstable_rethrow(error);
        setSubmitError(CREATE_CLINIC_ERROR);
      }
    });
  }

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      onChange={saveDraft}
      noValidate
      className="flex flex-col gap-4"
    >
      <Input
        label="Nombre del consultorio"
        name="name"
        value={suggestedName}
        autoComplete="organization"
        placeholder="Consultorio Dra. Quispe"
        error={fieldError(fieldErrors, "name")}
      />
      <Input
        label="Dirección"
        name="address"
        autoComplete="street-address"
        placeholder="Av. José Larco 812, of. 304, Miraflores"
        error={fieldError(fieldErrors, "address")}
      />
      {specialties ? (
        <Select
          label="Tu especialidad"
          name="specialty"
          defaultValue=""
          error={fieldError(fieldErrors, "specialty")}
          options={[
            { label: "Elige tu especialidad", value: "" },
            ...specialties.map((name) => ({ label: name, value: name })),
          ]}
        />
      ) : (
        <div
          role="alert"
          className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          <p>{SPECIALTIES_LOAD_ERROR}</p>
          <Link
            href="/onboarding"
            className="mt-1 inline-block font-medium underline"
          >
            Intentar de nuevo
          </Link>
        </div>
      )}

      {submitError && (
        <p
          role="alert"
          className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {submitError}
        </p>
      )}

      <div className="flex flex-col gap-2">
        <Button
          type="submit"
          className="w-full"
          disabled={isPending || !specialties}
        >
          {isPending ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Creando tu consultorio…
            </>
          ) : (
            "Crear mi consultorio"
          )}
        </Button>
        {/* «Atrás» vuelve a «Tu plan» (D-15); el borrador queda guardado. */}
        <Button asChild variant="outline" className="w-full text-brand-ink">
          <Link href="/onboarding?paso=plan">Atrás</Link>
        </Button>
      </div>
    </form>
  );
}
