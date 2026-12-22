import { buildOtpAuthUri, encryptTotpSecret, generateTotpSecret } from '../auth/totp.ts';
import { loadConfig } from '../config.ts';
import { prisma } from '../database.ts';
import { emailSchema, passwordSchema } from '../env.ts';
import { hashPassword } from '../password.ts';

async function main() {
  const [, , rawEmail, rawPassword] = process.argv;
  if (!rawEmail || !rawPassword) {
    console.error('Uso: tsx src/scripts/createAdmin.ts <email> <password>');
    process.exit(1);
  }

  const email = emailSchema.parse(rawEmail);
  const password = passwordSchema.parse(rawPassword);
  const config = loadConfig();
  const passwordHash = await hashPassword(password);
  const totpSecret = generateTotpSecret();
  const totpSecretEncrypted = encryptTotpSecret(totpSecret, config.appSecret);

  const user = await prisma.user.upsert({
    where: { email },
    create: {
      email,
      passwordHash,
      role: 'ADMIN',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
      totpSecretEncrypted,
    },
    update: {
      passwordHash,
      role: 'ADMIN',
      status: 'ACTIVE',
      totpSecretEncrypted,
    },
  });

  console.log(`Admin listo: ${user.email} (id: ${user.id})`);
  console.log(`TOTP URI (escanear en Authenticator): ${buildOtpAuthUri(email, totpSecret)}`);
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error('Error creando admin:', err instanceof Error ? err.message : String(err));
  await prisma.$disconnect();
  process.exit(1);
});
