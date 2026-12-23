"use client";

import LoadingSpin from "@/assets/loading-spin.svg";
import { Form } from "@/components/ui/form";
import { UseRegisterRestaurantForm } from "@/hooks/UseForms";
import { Button } from "@/components/ui/button";
import { FormEvent, useRef, useState } from "react";
import Image from "next/image";
import RestaurantFormField from "./RestaurantFormField";
import { handleRegisterRestaurant } from "@/business/restaurant/restaurantBusiness";
import { lookupAddressByCep, normalizeCepDigits } from "@/lib/cep";
import { notify } from "@/lib/toast";
import { useRouter } from "next/navigation";

interface RegisterRestaurantFormProps {
  ownerFullName?: string;
  avatarUrl?: string;
  email: string;
  emailVerified: boolean;
  id: string;
}

export default function RegisterRestaurantForm({
  ownerFullName,
  email,
  id,
  avatarUrl,
  emailVerified,
}: RegisterRestaurantFormProps) {
  const [loading, setLoading] = useState(false);
  const [lookingUpCep, setLookingUpCep] = useState(false);
  const lastFetchedCep = useRef<string>("");
  const router = useRouter();

  const form = UseRegisterRestaurantForm({
    ownerFullName,
    email,
    id,
    avatarUrl,
    emailVerified,
  });

  const handleCepLookup = async (rawCep: string) => {
    const digits = normalizeCepDigits(rawCep);
    if (digits.length !== 8 || digits === lastFetchedCep.current) return;

    lastFetchedCep.current = digits;
    setLookingUpCep(true);
    try {
      const result = await lookupAddressByCep(digits);
      if (!result) {
        notify.error("CEP não encontrado. Confira o número ou preencha o endereço manualmente.");
        return;
      }
      form.setValue("address", result.address, { shouldValidate: true, shouldDirty: true });
    } catch {
      notify.error("Não foi possível consultar o CEP agora. Preencha o endereço manualmente.");
    } finally {
      setLookingUpCep(false);
    }
  };

  const dataToSubmit = (e: FormEvent<HTMLFormElement>) => {
    const formData = new FormData(e.currentTarget);
    return {
      ownerFullName: ownerFullName || (formData.get("ownerFullName") as string),
      email: email,
      emailVerified: emailVerified,
      name: formData.get("name") as string,
      cep: (formData.get("cep") as string) ?? "",
      address: formData.get("address") as string,
      addressNumber: (formData.get("addressNumber") as string) ?? "",
      phoneNumber: formData.get("phoneNumber") as string,
      providerAvatarUrl: avatarUrl || "",
      supabaseId: id,
      document: formData.get("document") as string,
    };
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoading(true);
    try {
      const response = await notify.promise(
        handleRegisterRestaurant(dataToSubmit(e)),
        {
          loading: "Cadastrando restaurante...",
          success: "Seu restaurante foi cadastrado com sucesso!",
          error: "Não foi possível cadastrar o restaurante, tente novamente.",
        }
      );
      form.reset();
      const targetSlug = (response as { slug?: string; RestaurantId?: string }).slug ?? response.RestaurantId ?? id;
      router.push(`/dashboard/${targetSlug}`);
    } catch {
      // notify.promise already surfaced the error toast
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto my-6 border border-zinc-600 rounded-xl p-10 overflow-hidden bg-background-default">
      <h2 className="scroll-m-20 border-b border-primary pb-2 text-3xl font-semibold tracking-tight first:mt-0">
        Cadastre seu restaurante
      </h2>

      <Form {...form}>
        <form onSubmit={handleSubmit}>
          <div className="flex flex-col w-full gap-6 mt-12 mb-12 mx-auto">
            <RestaurantFormField
              control={form.control}
              name="name"
              type="text"
              label="Nome do restaurante"
              placeholder="Nome do restaurante"
              errorMessage={form.formState.errors.name?.message}
              blurEvent={async () => {
                await form.trigger("name");
              }}
            />

            <div className="space-y-1">
              <RestaurantFormField
                control={form.control}
                name="cep"
                label="CEP"
                type="text"
                placeholder="00000-000"
                changeEventType="cep"
                onValueChange={(value) => {
                  void handleCepLookup(value);
                }}
                blurEvent={() => {
                  void handleCepLookup(form.getValues("cep") ?? "");
                }}
              />
              {lookingUpCep && (
                <p className="ml-2 font-inter text-xs text-foreground-default/70">
                  Buscando endereço pelo CEP...
                </p>
              )}
            </div>

            <RestaurantFormField
              control={form.control}
              name="address"
              label="Endereço"
              type="text"
              placeholder="Endereço"
              errorMessage={form.formState.errors.address?.message}
              blurEvent={async () => {
                await form.trigger("address");
              }}
            />

            <RestaurantFormField
              control={form.control}
              name="addressNumber"
              label="Número"
              type="text"
              placeholder="Ex: 1000 ou S/N"
              errorMessage={form.formState.errors.addressNumber?.message}
              blurEvent={async () => {
                await form.trigger("addressNumber");
              }}
            />

            <RestaurantFormField
              control={form.control}
              name="phoneNumber"
              label="Telefone"
              type="text"
              placeholder="(11) 99999-9999"
              errorMessage={form.formState.errors.phoneNumber?.message}
              blurEvent={async () => {
                await form.trigger("phoneNumber");
              }}
              changeEventType="phone"
            />

            {!ownerFullName && (
              <RestaurantFormField
                control={form.control}
                name="ownerFullName"
                label="Nome do proprietário"
                type="text"
                placeholder="Nome do proprietário"
                errorMessage={form.formState.errors.ownerFullName?.message}
                blurEvent={async () => {
                  await form.trigger("ownerFullName");
                }}
              />
            )}

            <RestaurantFormField
              control={form.control}
              name="document"
              label="Documento"
              placeholder="Documento"
              type="text"
              errorMessage={form.formState.errors.document?.message}
              blurEvent={async () => {
                await form.trigger("document");
              }}
              changeEventType="document"
            />
          </div>
          <div className="flex justify-center">
            <Button
              type="submit"
              className=" bg-button hover:bg-button-solid hover:text-background rounded-xl text-foreground-default h-16 w-[90%] text-2xl font-bold transition-all duration-900"
              disabled={!form.formState.isValid || loading}
            >
              {loading ? (
                <Image
                  src={LoadingSpin}
                  alt="Loading"
                  className="h-12 w-12 animate-spin"
                />
              ) : (
                "Cadastrar"
              )}
            </Button>
          </div>
        </form>
      </Form>
    </div>
  );
}