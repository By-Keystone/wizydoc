"use client";

import { Field, Input, Select } from "@/components/common/form";
import { Button } from "@/components/ui/button";
import { PhoneInput, splitPhone } from "@/components/ui/phone-input";
import { useFocusFirstInvalid } from "@/hooks/useFocusFirstInvalid";
import { savePersonalDataAction } from "@/lib/actions/onboarding/save-personal-data.action";
import { type FieldErrors, fieldError } from "@/lib/actions/types";
import { SAVE_PERSONAL_DATA_ERROR } from "@/lib/onboarding/messages";
import {
  DEFAULT_PHONE_COUNTRY_CODE,
  SOUTH_AMERICA_COUNTRIES,
} from "@/lib/onboarding/phone-countries";
import { TREATMENT_OPTIONS, displayName } from "@/lib/treatment";
import { Loader2 } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { type FormEvent, useRef, useState, useTransition } from "react";

type Fields = {
  treatment: string;
  givenName: string;
  familyName: string;
  phone: string;
};

export interface SavedPersonalData {
  treatment: string;
  givenName: string;
  familyName: string;
  phone: string;
}

const EMPTY: SavedPersonalData = {
  treatment: "",
  givenName: "",
  familyName: "",
  phone: "",
};

interface Props {
  /** Lo ya guardado, al volver con «Atrás» desde «Tu plan» (D-10). */
  saved?: SavedPersonalData;
}

/**
 * Paso 1 del onboarding (D-3 de docs/features/onboarding-por-pasos/plan.md).
 * Los campos no son controlados: `onSubmit` evita que React los vacíe tras un
 * error, y el estado sólo alimenta la vista previa.
 */
export function PersonalDataStep({ saved = EMPTY }: Props) {
  const formRef = useRef<HTMLFormElement>(null);
  const [preview, setPreview] = useState({
    treatment: saved.treatment,
    givenName: saved.givenName,
    familyName: saved.familyName,
  });
  const savedPhone = splitPhone(saved.phone, DEFAULT_PHONE_COUNTRY_CODE);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<Fields>>();
  const [submitError, setSubmitError] = useState<string>();
  const [isPending, startTransition] = useTransition();

  useFocusFirstInvalid(formRef, fieldErrors);

  function updatePreview() {
    const form = formRef.current;
    if (!form) return;
    const data = new FormData(form);
    setPreview({
      treatment: String(data.get("treatment") ?? ""),
      givenName: String(data.get("givenName") ?? ""),
      familyName: String(data.get("familyName") ?? ""),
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
        // Si sale bien, la action redirige al paso siguiente y no vuelve.
        const state = await savePersonalDataAction(formData);
        if (state.status !== "error") return;
        if (state.fieldErrors) setFieldErrors({ ...state.fieldErrors });
        else setSubmitError(state.message);
      } catch (error) {
        unstable_rethrow(error);
        setSubmitError(SAVE_PERSONAL_DATA_ERROR);
      }
    });
  }

  const phoneError = fieldError(fieldErrors, "phone");
  const previewName = preview.givenName.trim()
    ? displayName(preview.treatment, preview.givenName, preview.familyName)
    : null;

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      onChange={updatePreview}
      noValidate
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-1">
        <Select
          label="Tratamiento"
          name="treatment"
          options={TREATMENT_OPTIONS}
          defaultValue={saved.treatment}
          aria-describedby="treatment-help"
        />
        <p id="treatment-help" className="text-xs text-brand-gray">
          Opcional. Sin tratamiento, tus pacientes ven solo tu nombre.
        </p>
      </div>
      <Input
        label="Nombre"
        name="givenName"
        value={saved.givenName}
        autoComplete="given-name"
        error={fieldError(fieldErrors, "givenName")}
      />
      <Input
        label="Apellido"
        name="familyName"
        value={saved.familyName}
        autoComplete="family-name"
        error={fieldError(fieldErrors, "familyName")}
      />
      <Field
        label="Celular"
        htmlFor="phone"
        hint="Para ayudarte con tu cuenta. Tus pacientes no lo ven."
        error={phoneError}
      >
        <PhoneInput
          id="phone"
          name="phone"
          autoComplete="tel-national"
          placeholder="987 654 321"
          countries={SOUTH_AMERICA_COUNTRIES}
          defaultCountryCode={savedPhone.countryCode}
          defaultValue={savedPhone.number}
          invalid={!!phoneError}
          aria-describedby={
            phoneError ? "phone-hint phone-error" : "phone-hint"
          }
        />
      </Field>

      {previewName && (
        <p className="break-words text-[13px] text-brand-gray">
          Así te verán tus pacientes:{" "}
          <b className="text-brand-ink">{previewName}</b>
        </p>
      )}

      {submitError && (
        <p
          role="alert"
          className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {submitError}
        </p>
      )}

      <Button type="submit" className="mt-2 w-full" disabled={isPending}>
        {isPending ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Guardando…
          </>
        ) : (
          "Continuar"
        )}
      </Button>
    </form>
  );
}
