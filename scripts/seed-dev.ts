import crypto from "node:crypto";
import prisma from "../app/db.server";

async function main() {
  const email = "dev@gimik.local";
  const user = await prisma.user.upsert({
    where: { email },
    update: {},
    create: { email },
  });

  const existingMember = await prisma.tenantMember.findFirst({
    where: { userId: user.id },
    include: { tenant: true },
  });

  let tenantId = existingMember?.tenantId;
  if (!tenantId) {
    const tenant = await prisma.tenant.create({
      data: {
        name: "Gimik Demo Store",
        planTier: "PRO",
        monthlyQuestionCap: 3000,
        monthlyQuestionsUsed: 42,
        supportEmail: "support@gimik-demo.local",
        publishableKey: `pk_live_dev_${crypto.randomBytes(8).toString("hex")}`,
        allowedOrigins: JSON.stringify(["http://localhost:4173", "http://localhost:3000"]),
        paymentProvider: "STRIPE",
        subscriptionStatus: "ACTIVE",
        shop: {
          create: {
            shopDomain: "gimik-demo.myshopify.com",
            planTier: "PRO",
            monthlyQuestionCap: 3000,
            monthlyQuestionsUsed: 42,
          },
        },
        members: {
          create: {
            userId: user.id,
            role: "OWNER",
          },
        },
      },
    });
    tenantId = tenant.id;
  }

  console.log(JSON.stringify({ seeded: true, email, tenantId }));
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
