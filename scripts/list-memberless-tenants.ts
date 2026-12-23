import prisma from "../app/db.server";

async function main() {
  const tenants = await prisma.tenant.findMany({
    where: {
      members: { none: {} },
    },
    select: {
      id: true,
      name: true,
      paymentProvider: true,
      subscriptionStatus: true,
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
  });

  console.log(
    JSON.stringify({
      count: tenants.length,
      tenants,
    }, null, 2),
  );
}

main()
  .catch((err) => {
    console.error("Failed to list memberless tenants:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
