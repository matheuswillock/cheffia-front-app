"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

type CategoryItem = {
  id: string
  name: string
  sortOrder: number
  isPublished: boolean
}

type CatalogItem = {
  id: string
  categoryId: string
  name: string
  priceCents: number
  isPublished: boolean
  isAvailable: boolean
}

export function CatalogManager({ restaurantSlug }: { restaurantSlug: string }) {
  const [categories, setCategories] = useState<CategoryItem[]>([])
  const [items, setItems] = useState<CatalogItem[]>([])
  const [loading, setLoading] = useState(true)
  const [categoryName, setCategoryName] = useState("")
  const [itemName, setItemName] = useState("")
  const [itemPrice, setItemPrice] = useState("")
  const [itemCategoryId, setItemCategoryId] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadCatalog = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await fetch(`/api/restaurants/${restaurantSlug}/catalog`)
      const data = (await response.json()) as {
        categories?: CategoryItem[]
        items?: CatalogItem[]
      }
      if (!response.ok) {
        setError("Não foi possível carregar o catálogo.")
        return
      }
      const loadedCategories = data.categories ?? []
      setCategories(loadedCategories)
      setItems(data.items ?? [])
      if (loadedCategories.length > 0) {
        setItemCategoryId((prev) => prev || loadedCategories[0]!.id)
      }
    } catch {
      setError("Erro de conexão ao carregar o catálogo.")
    } finally {
      setLoading(false)
    }
  }, [restaurantSlug])

  useEffect(() => {
    void loadCatalog()
  }, [loadCatalog])

  async function handleCreateCategory(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      const response = await fetch(`/api/restaurants/${restaurantSlug}/catalog`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "category", name: categoryName }),
      })
      const data = (await response.json()) as { category?: CategoryItem }
      if (!response.ok || !data.category) {
        toast.error("Não foi possível criar a categoria.")
        return
      }
      setCategories((prev) => [...prev, data.category!])
      if (!itemCategoryId) setItemCategoryId(data.category.id)
      setCategoryName("")
      toast.success("Categoria criada.")
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateItem(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      const priceCents = Math.round(Number(itemPrice.replace(",", ".")) * 100)
      const response = await fetch(`/api/restaurants/${restaurantSlug}/catalog`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kind: "item",
          categoryId: itemCategoryId,
          name: itemName,
          priceCents,
        }),
      })
      const data = (await response.json()) as { item?: CatalogItem }
      if (!response.ok || !data.item) {
        toast.error("Não foi possível criar o item.")
        return
      }
      setItems((prev) => [...prev, data.item!])
      setItemName("")
      setItemPrice("")
      toast.success("Item adicionado ao cardápio.")
    } finally {
      setBusy(false)
    }
  }

  async function handleToggleAvailability(item: CatalogItem) {
    setBusy(true)
    try {
      const response = await fetch(`/api/restaurants/${restaurantSlug}/catalog/items/${item.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ isAvailable: !item.isAvailable }),
      })
      const data = (await response.json()) as { item?: CatalogItem }
      if (!response.ok || !data.item) {
        toast.error("Não foi possível atualizar disponibilidade.")
        return
      }
      setItems((prev) => prev.map((it) => (it.id === item.id ? data.item! : it)))
    } finally {
      setBusy(false)
    }
  }

  async function handleArchiveItem(itemId: string) {
    setBusy(true)
    try {
      const response = await fetch(`/api/restaurants/${restaurantSlug}/catalog/items/${itemId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ archive: true }),
      })
      if (!response.ok) {
        toast.error("Não foi possível arquivar o item.")
        return
      }
      setItems((prev) => prev.filter((it) => it.id !== itemId))
      toast.success("Item arquivado (histórico preservado).")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <Card className="border-border bg-card text-card-foreground">
        <CardHeader>
          <CardTitle className="font-clash text-xl">Nova categoria</CardTitle>
          <CardDescription>Organize o cardápio por categorias publicadas.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleCreateCategory(e)} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1 space-y-2">
              <Label htmlFor="cat-name">Nome da categoria</Label>
              <Input
                id="cat-name"
                value={categoryName}
                onChange={(e) => setCategoryName(e.target.value)}
                required
              />
            </div>
            <Button type="submit" disabled={busy}>
              Adicionar categoria
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="border-border bg-card text-card-foreground">
        <CardHeader>
          <CardTitle className="font-clash text-xl">Novo item</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleCreateItem(e)} className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="item-category">Categoria</Label>
              <select
                id="item-category"
                value={itemCategoryId}
                onChange={(e) => setItemCategoryId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm"
                required
              >
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="item-name">Nome do item</Label>
              <Input
                id="item-name"
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="item-price">Preço (R$)</Label>
              <Input
                id="item-price"
                placeholder="32.00"
                value={itemPrice}
                onChange={(e) => setItemPrice(e.target.value)}
                required
              />
            </div>
            <div className="sm:col-span-3">
              <Button type="submit" disabled={busy || categories.length === 0}>
                Adicionar item
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="border-border bg-card text-card-foreground">
        <CardHeader>
          <CardTitle className="font-clash text-xl">Itens do cardápio</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {loading ? (
            <p className="text-sm text-muted-foreground">Carregando catálogo...</p>
          ) : items.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum item cadastrado.</p>
          ) : (
            <ul className="space-y-2">
              {items.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-col gap-2 rounded-md border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{item.name}</span>
                      <Badge variant="outline">
                        {item.isAvailable ? "Disponível" : "Indisponível"}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      R$ {(item.priceCents / 100).toFixed(2)}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void handleToggleAvailability(item)}
                    >
                      {item.isAvailable ? "Pausar" : "Disponibilizar"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void handleArchiveItem(item.id)}
                    >
                      Arquivar
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
