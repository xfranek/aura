FROM oven/bun:1
WORKDIR /app

COPY xperx/package.json xperx/bun.lock xperx/tsconfig.base.json ./
COPY xperx/packages/backend/package.json packages/backend/
COPY xperx/packages/xperx-partner-sdk/package.json packages/xperx-partner-sdk/
COPY xperx/packages/partner-demo/package.json packages/partner-demo/
COPY xperx/packages/blockchain/package.json packages/blockchain/
COPY xperx/packages/berkshire-demo/package.json packages/berkshire-demo/
COPY xperx/packages/castar-sdk/package.json packages/castar-sdk/
RUN bun install --frozen-lockfile

COPY xperx/packages/xperx-partner-sdk/src packages/xperx-partner-sdk/src
COPY xperx/packages/xperx-partner-sdk/tsconfig.json packages/xperx-partner-sdk/
COPY xperx/packages/backend/src packages/backend/src
COPY xperx/packages/backend/tsconfig.json packages/backend/
COPY xperx/packages/backend/drizzle.config.ts packages/backend/
COPY xperx/packages/backend/seed.ts packages/backend/

COPY xperx/packages/backend/entrypoint.sh /app/entrypoint.sh

WORKDIR /app/packages/backend
EXPOSE 3000
ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["bun", "run", "src/index.ts"]
