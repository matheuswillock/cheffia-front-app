import { unauthorized } from "@/lib/utils";
import { redirect } from "next/navigation";
import { RegisterRestaurantFormData } from "@/types/formTypes";
import { getRestaurantById } from "@/api/restaurant";
import {verifySessionClient, createClient} from "@/utils/supabase/client";
import { OutputGetRestaurantById } from "@/models/dtos/output/OutputGetRestaurantById";

function toRestaurantSlug(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
  return base.length >= 2 ? base : `restaurante-${Date.now().toString(36)}`;
}

export const handleRegisterRestaurant = async (
  data: RegisterRestaurantFormData
): Promise<{ RestaurantId: string; slug: string }> => {
  const payload = {
    name: data.name,
    slug: toRestaurantSlug(data.name),
    cep: data.cep ?? "",
    address: data.address,
    addressNumber: data.addressNumber,
    phoneNumber: data.phoneNumber.replace(/[^0-9]/g, ""),
    ownerFullName: data.ownerFullName,
    document: data.document.replace(/[^0-9]/g, ""),
  };

  let response = await fetch("/api/restaurants/onboarding", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (response.status === 409) {
    payload.slug = `${payload.slug.slice(0, 48)}-${Math.random().toString(36).slice(2, 6)}`;
    response = await fetch("/api/restaurants/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  }

  if (!response.ok) {
    throw new Error("Erro ao cadastrar restaurante");
  }

  const created = (await response.json()) as { restaurantId: string; slug: string };
  return { RestaurantId: created.restaurantId, slug: created.slug };
};

export const handleGetRestaurantById = async (id: string): Promise<OutputGetRestaurantById> => {
  try {

    const sessionIsValid = await verifySessionClient();

    if (!sessionIsValid) unauthorized();

    const response = await getRestaurantById(id);

    // TODO: Criar tipos de erros para quando não encontrar o restaurante, não puder cadastrar um restaurante já cadastrado;
    if (!response.isValid) redirect('/register/restaurant');

    return OutputGetRestaurantById.fromOutputResult(response);
  } catch (error) {
    console.error('Error getting restaurant:', error);
    throw error;
    // TODO: Redirect to error page;
    // redirect('/error');
  }
}

export const handleLogout = async () => {
  const supabase = await createClient()
  const { error } = await supabase.auth.signOut()

  if (error) return redirect('/error')

  return redirect('/sign-in')
}