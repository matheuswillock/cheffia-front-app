import { ArrowLeft, ArrowRight } from "lucide-react"
import Image from "next/image"
import Link from "next/link"
import { Button } from "@/components/ui/button"

type StatusPageCardProps = {
  eyebrow: string
  tone?: "primary" | "destructive"
  title: string
  description: string
  primaryHref: string
  primaryLabel: string
  secondaryHref?: string
  secondaryLabel?: string
}

/** Shared card layout for auxiliary auth/status pages aligned with Cheffia DESIGN.md tokens. */
export function StatusPageCard({
  eyebrow,
  tone = "primary",
  title,
  description,
  primaryHref,
  primaryLabel,
  secondaryHref = "/",
  secondaryLabel = "Voltar ao site",
}: StatusPageCardProps) {
  const eyebrowToneClass = tone === "destructive" ? "text-destructive" : "text-primary"

  return (
    <main className="flex min-h-svh w-full flex-col items-center justify-center bg-background-default px-6 py-12 text-foreground-default">
      <div className="w-full max-w-md rounded-xl border border-border-default bg-background-card p-8">
        <Image
          src="/assets/Icons/logo-horizontal.svg"
          alt="Marca Cheffia"
          width={140}
          height={38}
          className="mb-8 h-9 w-auto"
        />

        <p className={`mb-2 font-inter text-xs font-semibold uppercase tracking-[0.2em] ${eyebrowToneClass}`}>
          {eyebrow}
        </p>
        <h1 className="font-clash text-h2 font-normal text-foreground-default [text-wrap:balance]">
          {title}
        </h1>
        <p className="mt-3 font-inter text-base leading-relaxed text-foreground-default/75 [text-wrap:pretty]">
          {description}
        </p>

        <div className="mt-8 flex flex-col gap-3">
          <Button asChild className="group h-12 w-full font-inter text-sm font-semibold">
            <Link href={primaryHref}>
              {primaryLabel}
              <ArrowRight size={17} className="transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </Link>
          </Button>
          <Link
            href={secondaryHref}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md font-inter text-sm text-foreground-default/70 transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            {secondaryLabel}
          </Link>
        </div>
      </div>
    </main>
  )
}
