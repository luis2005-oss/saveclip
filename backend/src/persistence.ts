import { createHash } from 'node:crypto';

import type { PrismaClient } from '@prisma/client';

export type AccountRole = 'FREE' | 'PREMIUM' | 'ADMIN';
export type DevicePlatform = 'ANDROID' | 'IOS' | 'OTHER';
export type MediaPlatform = 'YOUTUBE' | 'TIKTOK' | 'INSTAGRAM' | 'FACEBOOK' | 'WHATSAPP';
export type JobState = 'RUNNING' | 'SUCCEEDED' | 'FAILED';
export type DownloadStatus = 'STARTED' | 'COMPLETED' | 'FAILED';

export type Account = {
  userId: string;
  deviceId: string;
  role: AccountRole;
  status: 'ACTIVE' | 'SUSPENDED';
  premiumUntil?: Date | null;
  email?: string | null;
  emailVerifiedAt?: Date | null;
};

export type UserRecord = {
  id: string;
  email: string | null;
  passwordHash: string | null;
  role: AccountRole;
  premiumUntil: Date | null;
  status: 'ACTIVE' | 'SUSPENDED';
  emailVerifiedAt: Date | null;
  totpSecretEncrypted?: string | null;
};

export type RefreshTokenRecord = {
  id: string;
  userId: string;
  familyId: string;
  tokenHash: string;
  deviceId: string | null;
  userAgent: string | null;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedBy: string | null;
};

export type EmailTokenPurpose = 'VERIFY_EMAIL' | 'RESET_PASSWORD';
export type PaymentMethod = 'YAPE' | 'PLIN' | 'TRANSFER';
export type PaymentStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export type PaymentRequestRecord = {
  id: string;
  userId: string;
  planMonths: number;
  amountPen: number;
  method: PaymentMethod;
  operationNumber: string;
  referenceCode: string;
  receiptKey: string;
  status: PaymentStatus;
  rejectReason: string | null;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
  userEmail?: string | null;
};

export type AuditLogRecord = {
  id: string;
  actorId: string | null;
  action: string;
  target: string;
  meta: unknown;
  createdAt: Date;
};

export type PlanLimitsMap = Partial<
  Record<AccountRole, { maxHeight: number | null; maxAudioBitrate: number | null }>
>;

export type LoginUser = {
  userId: string;
  role: AccountRole;
  status: 'ACTIVE' | 'SUSPENDED';
  passwordHash: string | null;
};

export type TikTokOAuthState = {
  stateHash: string;
  userId: string;
  deviceId: string;
  expiresAt: Date;
};

export type TikTokConnection = {
  userId: string;
  openId: string;
  accessTokenEncrypted: string;
  refreshTokenEncrypted: string;
  scopes: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
};

export type TikTokDataExport = {
  requestId: string;
  userId: string;
  deviceId: string;
  createdAt: Date;
};

export type Persistence = {
  registerDevice(input: {
    installationId: string;
    appVersion: string;
    platform: DevicePlatform;
  }): Promise<Account>;
  authenticate(installationId: string): Promise<Account | null>;
  findUserForLogin(email: string): Promise<LoginUser | null>;
  loginDevice(input: {
    installationId: string;
    appVersion: string;
    platform: DevicePlatform;
    userId: string;
  }): Promise<Account>;
  logoutDevice(installationId: string): Promise<Account | null>;
  getAccount(userId: string): Promise<Omit<Account, 'deviceId'> | null>;
  createUser(input: { email: string; passwordHash: string; role?: AccountRole }): Promise<UserRecord>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(userId: string): Promise<UserRecord | null>;
  updateUserPassword(userId: string, passwordHash: string): Promise<void>;
  markEmailVerified(userId: string, at: Date): Promise<void>;
  downgradeExpiredPremium(now: Date): Promise<number>;
  createRefreshToken(input: {
    id?: string;
    userId: string;
    familyId: string;
    tokenHash: string;
    deviceId?: string | null;
    userAgent?: string | null;
    expiresAt: Date;
  }): Promise<{ id: string }>;
  findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null>;
  rotateRefreshToken(input: {
    oldId: string;
    newId: string;
    userId: string;
    familyId: string;
    newTokenHash: string;
    deviceId?: string | null;
    userAgent?: string | null;
    newExpiresAt: Date;
    now: Date;
  }): Promise<void>;
  revokeRefreshTokenFamily(familyId: string, now: Date): Promise<void>;
  revokeRefreshTokenByHash(tokenHash: string, now: Date): Promise<boolean>;
  revokeAllUserRefreshTokens(userId: string, now: Date): Promise<void>;
  createEmailToken(input: {
    userId: string;
    purpose: EmailTokenPurpose;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<void>;
  consumeEmailToken(input: {
    purpose: EmailTokenPurpose;
    tokenHash: string;
    now: Date;
  }): Promise<{ userId: string } | null>;
  getPlansConfig(): Promise<PlanLimitsMap>;
  writeAuditLog(input: {
    actorId: string | null;
    action: string;
    target: string;
    meta?: Record<string, unknown>;
  }): Promise<void>;
  countPendingPaymentRequests(userId: string): Promise<number>;
  countDailyPaymentRequests(userId: string, since: Date): Promise<number>;
  findPaymentRequestByReference(userId: string, referenceCode: string): Promise<PaymentRequestRecord | null>;
  createPaymentRequest(input: {
    userId: string;
    planMonths: number;
    amountPen: number;
    method: PaymentMethod;
    operationNumber: string;
    referenceCode: string;
    receiptKey: string;
  }): Promise<PaymentRequestRecord>;
  listUserPaymentRequests(userId: string): Promise<PaymentRequestRecord[]>;
  listAdminPaymentRequests(status?: PaymentStatus): Promise<PaymentRequestRecord[]>;
  approvePaymentRequest(input: {
    paymentId: string;
    adminId: string;
    now: Date;
  }): Promise<{ payment: PaymentRequestRecord; premiumUntil: Date } | null>;
  rejectPaymentRequest(input: {
    paymentId: string;
    adminId: string;
    reason: string;
    now: Date;
  }): Promise<PaymentRequestRecord | null>;
  searchUsers(query: string): Promise<Array<Omit<UserRecord, 'passwordHash' | 'totpSecretEncrypted'>>>;
  adminUpdateUserPlan(input: {
    userId: string;
    adminId: string;
    role: AccountRole;
    premiumUntil: Date | null;
    now: Date;
  }): Promise<UserRecord | null>;
  adminUpdateUserStatus(input: {
    userId: string;
    adminId: string;
    status: 'ACTIVE' | 'SUSPENDED';
  }): Promise<UserRecord | null>;
  listAuditLogs(limit?: number): Promise<AuditLogRecord[]>;
  setUserAdminTotp(userId: string, totpSecretEncrypted: string): Promise<void>;
  incrementRateLimit(key: string, windowStart: Date): Promise<number>;
  cleanupRateLimits(before: Date): Promise<void>;
  createJob(deviceId: string, downloadId?: string): Promise<string>;
  finishJob(id: string, state: Exclude<JobState, 'RUNNING'>, errorCode?: string | null): Promise<void>;
  recordProviderError(extractorVersion: string, errorCode: string, day: Date): Promise<void>;
  createDownload(input: {
    userId: string;
    deviceId: string;
    platform: MediaPlatform;
    height: number | null;
    sizeBytes: bigint | null;
  }): Promise<{ downloadId: string; jobId: string }>;
  finishDownload(input: {
    downloadId: string;
    deviceId: string;
    status: Exclude<DownloadStatus, 'STARTED'>;
    sizeBytes?: bigint | null;
    errorCode?: string | null;
  }): Promise<boolean>;
  createTikTokOAuthState(input: TikTokOAuthState): Promise<void>;
  consumeTikTokOAuthState(stateHash: string, now: Date): Promise<Omit<TikTokOAuthState, 'stateHash'> | null>;
  cleanupTikTokOAuthStates(before: Date): Promise<void>;
  upsertTikTokConnection(input: TikTokConnection): Promise<void>;
  getTikTokConnection(userId: string): Promise<TikTokConnection | null>;
  deleteTikTokConnection(userId: string): Promise<void>;
  createTikTokDataExport(input: TikTokDataExport): Promise<void>;
  getTikTokDataExport(requestId: string, userId: string): Promise<TikTokDataExport | null>;
  getLatestTikTokDataExport(userId: string, deviceId: string): Promise<TikTokDataExport | null>;
};

const hashInstallationId = (installationId: string) =>
  createHash('sha256').update(installationId).digest('hex');

function accountFrom(device): Account {
  return {
    userId: device.user.id,
    deviceId: device.id,
    role: device.user.role,
    status: device.user.status,
    premiumUntil: device.user.premiumUntil ?? null,
    email: device.user.email ?? null,
    emailVerifiedAt: device.user.emailVerifiedAt ?? null,
  };
}

export function createPrismaPersistence(prisma: PrismaClient): Persistence {
  return {
    async registerDevice({ installationId, appVersion, platform }) {
      const device = await prisma.device.upsert({
        where: { authTokenHash: hashInstallationId(installationId) },
        create: {
          authTokenHash: hashInstallationId(installationId),
          appVersion,
          platform,
          user: { create: { role: 'FREE' } },
        },
        update: { appVersion, platform, lastSeenAt: new Date() },
        include: { user: true },
      });
      return accountFrom(device);
    },

    async authenticate(installationId) {
      const device = await prisma.device.findUnique({
        where: { authTokenHash: hashInstallationId(installationId) },
        include: { user: true },
      });
      if (!device) return null;
      await prisma.device.update({
        where: { id: device.id },
        data: { lastSeenAt: new Date() },
      });
      return accountFrom(device);
    },

    async findUserForLogin(email) {
      const user = await prisma.user.findUnique({
        where: { email },
        select: { id: true, role: true, status: true, passwordHash: true },
      });
      return user
        ? { userId: user.id, role: user.role, status: user.status, passwordHash: user.passwordHash }
        : null;
    },

    async loginDevice({ installationId, appVersion, platform, userId }) {
      const device = await prisma.device.upsert({
        where: { authTokenHash: hashInstallationId(installationId) },
        create: {
          authTokenHash: hashInstallationId(installationId),
          appVersion,
          platform,
          user: { connect: { id: userId } },
        },
        update: { userId, appVersion, platform, lastSeenAt: new Date() },
        include: { user: true },
      });
      return accountFrom(device);
    },

    async logoutDevice(installationId) {
      const device = await prisma.device.findUnique({
        where: { authTokenHash: hashInstallationId(installationId) },
        select: { id: true },
      });
      if (!device) return null;

      const account = await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({ data: { role: 'FREE' } });
        const updatedDevice = await tx.device.update({
          where: { id: device.id },
          data: { userId: user.id, lastSeenAt: new Date() },
          include: { user: true },
        });
        return accountFrom(updatedDevice);
      });
      return account;
    },

    async getAccount(userId) {
      const user = await prisma.user.findUnique({ where: { id: userId } });
      return user
        ? {
            userId: user.id,
            role: user.role,
            status: user.status,
            premiumUntil: user.premiumUntil ?? null,
            email: user.email ?? null,
            emailVerifiedAt: user.emailVerifiedAt ?? null,
          }
        : null;
    },

    async createUser({ email, passwordHash, role = 'FREE' }) {
      const user = await prisma.user.create({
        data: { email, passwordHash, role },
      });
      return {
        id: user.id,
        email: user.email,
        passwordHash: user.passwordHash,
        role: user.role,
        premiumUntil: user.premiumUntil,
        status: user.status,
        emailVerifiedAt: user.emailVerifiedAt,
      };
    },

    async findUserByEmail(email) {
      const user = await prisma.user.findUnique({ where: { email } });
      return user
        ? {
            id: user.id,
            email: user.email,
            passwordHash: user.passwordHash,
            role: user.role,
            premiumUntil: user.premiumUntil,
            status: user.status,
            emailVerifiedAt: user.emailVerifiedAt,
            totpSecretEncrypted: user.totpSecretEncrypted,
          }
        : null;
    },

    async findUserById(userId) {
      const user = await prisma.user.findUnique({ where: { id: userId } });
      return user
        ? {
            id: user.id,
            email: user.email,
            passwordHash: user.passwordHash,
            role: user.role,
            premiumUntil: user.premiumUntil,
            status: user.status,
            emailVerifiedAt: user.emailVerifiedAt,
            totpSecretEncrypted: user.totpSecretEncrypted,
          }
        : null;
    },

    async updateUserPassword(userId, passwordHash) {
      await prisma.user.update({ where: { id: userId }, data: { passwordHash } });
    },

    async markEmailVerified(userId, at) {
      await prisma.user.update({ where: { id: userId }, data: { emailVerifiedAt: at } });
    },

    async downgradeExpiredPremium(now) {
      const result = await prisma.user.updateMany({
        where: { role: 'PREMIUM', premiumUntil: { lte: now } },
        data: { role: 'FREE', premiumUntil: null },
      });
      return result.count;
    },

    async createRefreshToken({ id, userId, familyId, tokenHash, deviceId = null, userAgent = null, expiresAt }) {
      const created = await prisma.refreshToken.create({
        data: {
          ...(id ? { id } : {}),
          userId,
          familyId,
          tokenHash,
          deviceId,
          userAgent: userAgent?.slice(0, 255) ?? null,
          expiresAt,
        },
        select: { id: true },
      });
      return created;
    },

    async findRefreshTokenByHash(tokenHash) {
      return prisma.refreshToken.findUnique({ where: { tokenHash } });
    },

    async rotateRefreshToken({
      oldId,
      newId,
      userId,
      familyId,
      newTokenHash,
      deviceId = null,
      userAgent = null,
      newExpiresAt,
      now,
    }) {
      await prisma.$transaction([
        prisma.refreshToken.create({
          data: {
            id: newId,
            userId,
            familyId,
            tokenHash: newTokenHash,
            deviceId,
            userAgent: userAgent?.slice(0, 255) ?? null,
            expiresAt: newExpiresAt,
          },
        }),
        prisma.refreshToken.update({
          where: { id: oldId },
          data: { revokedAt: now, replacedBy: newId },
        }),
      ]);
    },

    async revokeRefreshTokenFamily(familyId, now) {
      await prisma.refreshToken.updateMany({
        where: { familyId, revokedAt: null },
        data: { revokedAt: now },
      });
    },

    async revokeRefreshTokenByHash(tokenHash, now) {
      const result = await prisma.refreshToken.updateMany({
        where: { tokenHash, revokedAt: null },
        data: { revokedAt: now },
      });
      return result.count > 0;
    },

    async revokeAllUserRefreshTokens(userId, now) {
      await prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      });
    },

    async createEmailToken({ userId, purpose, tokenHash, expiresAt }) {
      await prisma.emailToken.create({
        data: { userId, purpose, tokenHash, expiresAt },
      });
    },

    async consumeEmailToken({ purpose, tokenHash, now }) {
      return prisma.$transaction(async (tx) => {
        const record = await tx.emailToken.findUnique({ where: { tokenHash } });
        if (!record || record.purpose !== purpose || record.usedAt || record.expiresAt <= now) {
          return null;
        }
        await tx.emailToken.update({ where: { id: record.id }, data: { usedAt: now } });
        return { userId: record.userId };
      });
    },

    async getPlansConfig() {
      const rows = await prisma.plansConfig.findMany();
      const map: PlanLimitsMap = {};
      for (const row of rows) {
        map[row.plan] = { maxHeight: row.maxHeight, maxAudioBitrate: row.maxAudioBitrate };
      }
      return map;
    },

    async writeAuditLog({ actorId, action, target, meta }) {
      await prisma.auditLog.create({
        data: {
          actorId,
          action,
          target,
          ...(meta ? { meta: meta as object } : {}),
        },
      });
    },

    async countPendingPaymentRequests(userId) {
      return prisma.paymentRequest.count({ where: { userId, status: 'PENDING' } });
    },

    async countDailyPaymentRequests(userId, since) {
      return prisma.paymentRequest.count({ where: { userId, createdAt: { gte: since } } });
    },

    async findPaymentRequestByReference(userId, referenceCode) {
      return prisma.paymentRequest.findFirst({ where: { userId, referenceCode } });
    },

    async createPaymentRequest(input) {
      return prisma.paymentRequest.create({ data: input });
    },

    async listUserPaymentRequests(userId) {
      return prisma.paymentRequest.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 30,
      });
    },

    async listAdminPaymentRequests(status) {
      const rows = await prisma.paymentRequest.findMany({
        where: status ? { status } : undefined,
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: { user: { select: { email: true } } },
      });
      return rows.map(({ user, ...rest }) => ({ ...rest, userEmail: user.email }));
    },

    async approvePaymentRequest({ paymentId, adminId, now }) {
      return prisma.$transaction(async (tx) => {
        const payment = await tx.paymentRequest.findUnique({ where: { id: paymentId } });
        if (!payment || payment.status !== 'PENDING') return null;

        const user = await tx.user.findUnique({ where: { id: payment.userId } });
        if (!user) return null;

        const base =
          user.role === 'PREMIUM' && user.premiumUntil && user.premiumUntil > now
            ? user.premiumUntil
            : now;
        const nextPremiumUntil = new Date(base);
        nextPremiumUntil.setUTCMonth(nextPremiumUntil.getUTCMonth() + payment.planMonths);

        const updatedPayment = await tx.paymentRequest.update({
          where: { id: paymentId },
          data: { status: 'APPROVED', reviewedBy: adminId, reviewedAt: now },
        });
        await tx.user.update({
          where: { id: user.id },
          data: { role: 'PREMIUM', premiumUntil: nextPremiumUntil },
        });
        await tx.auditLog.create({
          data: {
            actorId: adminId,
            action: 'PAYMENT_APPROVED',
            target: payment.id,
            meta: {
              userId: user.id,
              planMonths: payment.planMonths,
              amountPen: payment.amountPen,
              premiumUntil: nextPremiumUntil.toISOString(),
            },
          },
        });
        return { payment: updatedPayment, premiumUntil: nextPremiumUntil };
      });
    },

    async rejectPaymentRequest({ paymentId, adminId, reason, now }) {
      return prisma.$transaction(async (tx) => {
        const payment = await tx.paymentRequest.findUnique({ where: { id: paymentId } });
        if (!payment || payment.status !== 'PENDING') return null;

        const updated = await tx.paymentRequest.update({
          where: { id: paymentId },
          data: { status: 'REJECTED', rejectReason: reason, reviewedBy: adminId, reviewedAt: now },
        });
        await tx.auditLog.create({
          data: {
            actorId: adminId,
            action: 'PAYMENT_REJECTED',
            target: payment.id,
            meta: { userId: payment.userId, reason },
          },
        });
        return updated;
      });
    },

    async searchUsers(query) {
      const q = query.trim();
      const isUuid = /^[0-9a-f-]{36}$/i.test(q);
      const users = await prisma.user.findMany({
        where: q
          ? isUuid
            ? { id: q }
            : { email: { contains: q.toLowerCase(), mode: 'insensitive' } }
          : undefined,
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          email: true,
          role: true,
          premiumUntil: true,
          status: true,
          emailVerifiedAt: true,
        },
      });
      return users;
    },

    async adminUpdateUserPlan({ userId, adminId, role, premiumUntil }) {
      return prisma.$transaction(async (tx) => {
        const user = await tx.user.update({
          where: { id: userId },
          data: { role, premiumUntil },
        });
        await tx.auditLog.create({
          data: {
            actorId: adminId,
            action: 'USER_PLAN_UPDATED',
            target: userId,
            meta: { role, premiumUntil: premiumUntil?.toISOString() ?? null },
          },
        });
        return user;
      });
    },

    async adminUpdateUserStatus({ userId, adminId, status }) {
      return prisma.$transaction(async (tx) => {
        const user = await tx.user.update({
          where: { id: userId },
          data: { status },
        });
        await tx.auditLog.create({
          data: {
            actorId: adminId,
            action: 'USER_STATUS_UPDATED',
            target: userId,
            meta: { status },
          },
        });
        return user;
      });
    },

    async listAuditLogs(limit = 100) {
      return prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: limit });
    },

    async setUserAdminTotp(userId, totpSecretEncrypted) {
      await prisma.user.update({ where: { id: userId }, data: { totpSecretEncrypted } });
    },

    async incrementRateLimit(key, windowStart) {
      const result = await prisma.rateLimit.upsert({
        where: { key_windowStart: { key, windowStart } },
        create: { key, windowStart, count: 1 },
        update: { count: { increment: 1 } },
        select: { count: true },
      });
      return result.count;
    },

    async cleanupRateLimits(before) {
      await prisma.rateLimit.deleteMany({ where: { windowStart: { lt: before } } });
    },

    async createJob(deviceId, downloadId) {
      const job = await prisma.job.create({ data: { deviceId, downloadId } });
      return job.id;
    },

    async finishJob(id, state, errorCode = null) {
      await prisma.job.update({
        where: { id },
        data: { state, finishedAt: new Date(), errorCode },
      });
    },

    async recordProviderError(extractorVersion, errorCode, day) {
      await prisma.providerLog.upsert({
        where: { extractorVersion_errorCode_day: { extractorVersion, errorCode, day } },
        create: { extractorVersion, errorCode, day, count: 1n },
        update: { count: { increment: 1n } },
      });
    },

    async createDownload({ userId, deviceId, platform, height, sizeBytes }) {
      return prisma.$transaction(async (tx) => {
        const download = await tx.download.create({
          data: { userId, deviceId, platform, height, sizeBytes },
        });
        const job = await tx.job.create({
          data: { deviceId, downloadId: download.id },
        });
        return { downloadId: download.id, jobId: job.id };
      });
    },

    async finishDownload({ downloadId, deviceId, status, sizeBytes, errorCode = null }) {
      const download = await prisma.download.findFirst({
        where: { id: downloadId, deviceId },
        select: { id: true },
      });
      if (!download) return false;
      await prisma.$transaction([
        prisma.download.update({
          where: { id: downloadId },
          data: {
            status,
            ...(sizeBytes !== undefined ? { sizeBytes } : {}),
          },
        }),
        prisma.job.updateMany({
          where: { downloadId, deviceId, state: 'RUNNING' },
          data: {
            state: status === 'COMPLETED' ? 'SUCCEEDED' : 'FAILED',
            finishedAt: new Date(),
            errorCode,
          },
        }),
      ]);
      return true;
    },

    async createTikTokOAuthState(input) {
      await prisma.tikTokOAuthState.create({ data: input });
    },

    async consumeTikTokOAuthState(stateHash, now) {
      return prisma.$transaction(async (tx) => {
        const state = await tx.tikTokOAuthState.findUnique({ where: { stateHash } });
        if (!state) return null;
        await tx.tikTokOAuthState.delete({ where: { stateHash } });
        if (state.expiresAt <= now) return null;
        return { userId: state.userId, deviceId: state.deviceId, expiresAt: state.expiresAt };
      });
    },

    async cleanupTikTokOAuthStates(before) {
      await prisma.tikTokOAuthState.deleteMany({ where: { expiresAt: { lt: before } } });
    },

    async upsertTikTokConnection(input) {
      await prisma.tikTokConnection.upsert({
        where: { userId: input.userId },
        create: input,
        update: {
          openId: input.openId,
          accessTokenEncrypted: input.accessTokenEncrypted,
          refreshTokenEncrypted: input.refreshTokenEncrypted,
          scopes: input.scopes,
          accessExpiresAt: input.accessExpiresAt,
          refreshExpiresAt: input.refreshExpiresAt,
        },
      });
    },

    async getTikTokConnection(userId) {
      return prisma.tikTokConnection.findUnique({ where: { userId } });
    },

    async deleteTikTokConnection(userId) {
      await prisma.tikTokConnection.deleteMany({ where: { userId } });
    },

    async createTikTokDataExport(input) {
      await prisma.tikTokDataExport.create({ data: input });
    },

    async getTikTokDataExport(requestId, userId) {
      return prisma.tikTokDataExport.findFirst({ where: { requestId, userId } });
    },

    async getLatestTikTokDataExport(userId, deviceId) {
      return prisma.tikTokDataExport.findFirst({
        where: { userId, deviceId },
        orderBy: { createdAt: 'desc' },
      });
    },
  };
}
