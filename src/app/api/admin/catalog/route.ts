import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";

export async function POST(req: Request) {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  }

  const body = await req.json();

  if (body.type === "ACTIVITY") {
    const item = await prisma.activity.create({
      data: { title: body.title, description: body.description },
    });
    return NextResponse.json({ item }, { status: 201 });
  }

  if (body.type === "PRICING") {
    const item = await prisma.pricingPlan.create({
      data: {
        name: body.name,
        price: body.price,
        description: body.description,
        popular: Boolean(body.popular),
      },
    });
    return NextResponse.json({ item }, { status: 201 });
  }

  if (body.type === "HOURS") {
    const item = await prisma.openingHour.create({
      data: {
        days: body.days,
        hours: body.hours,
        order: Number(body.order ?? 0),
      },
    });
    return NextResponse.json({ item }, { status: 201 });
  }

  if (body.type === "ALERT") {
    // Remplace l'ancienne bannière générale sans toucher aux alertes d'annulation automatiques
    await prisma.alert.updateMany({ where: { sessionId: null }, data: { isActive: false } });
    const item = await prisma.alert.create({
      data: { message: body.message, isActive: true },
    });
    return NextResponse.json({ item }, { status: 201 });
  }

  return NextResponse.json({ error: "Type invalide" }, { status: 400 });
}

export async function PUT(req: Request) {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  }

  const body = await req.json();
  if (body.type === "HOURS") {
    const updated = await prisma.openingHour.update({
      where: { id: Number(body.id) },
      data: { days: body.days, hours: body.hours },
    });
    return NextResponse.json({ updated });
  }

  // Modification d'une formule tarifaire (nom, prix, description, badge "Populaire")
  // Les paiements déjà encaissés ne changent pas : leur montant est enregistré dans la transaction.
  if (body.type === "PRICING") {
    const id = Number(body.id);
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const price = typeof body.price === "string" ? body.price.trim() : "";
    const description = typeof body.description === "string" ? body.description.trim() : "";

    if (!id || !name || !price || !description) {
      return NextResponse.json(
        { error: "Formule, prix et description sont obligatoires." },
        { status: 400 }
      );
    }

    const existing = await prisma.pricingPlan.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Formule introuvable." }, { status: 404 });
    }

    const updated = await prisma.pricingPlan.update({
      where: { id },
      data: { name, price, description, popular: Boolean(body.popular) },
    });
    return NextResponse.json({ updated });
  }

  return NextResponse.json({ error: "Type invalide" }, { status: 400 });
}

export async function DELETE(req: Request) {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") {
    return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const type = searchParams.get("type");
  const id = Number(searchParams.get("id"));

  if (type === "PRICING") {
    await prisma.pricingPlan.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  }

  if (type === "HOURS") {
    await prisma.openingHour.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  }

  // Suppression d'une discipline (le bouton existait mais la route renvoyait 400)
  if (type === "ACTIVITY") {
    await prisma.activity.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  }

  // Retrait de la bannière générale de l'admin (les alertes d'annulation automatiques ne sont pas touchées)
  if (type === "ALERT") {
    await prisma.alert.updateMany({
      where: { isActive: true, sessionId: null },
      data: { isActive: false },
    });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Paramètres invalides" }, { status: 400 });
}