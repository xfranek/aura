FROM oven/bun:1 AS build
WORKDIR /app

COPY xperx/package.json xperx/bun.lock xperx/tsconfig.base.json ./
COPY xperx/packages/berkshire-demo/package.json packages/berkshire-demo/
COPY xperx/packages/backend/package.json packages/backend/
COPY xperx/packages/xperx-partner-sdk/package.json packages/xperx-partner-sdk/
COPY xperx/packages/partner-demo/package.json packages/partner-demo/
COPY xperx/packages/blockchain/package.json packages/blockchain/
COPY xperx/packages/castar-sdk/package.json packages/castar-sdk/
RUN bun install --frozen-lockfile

COPY xperx/packages/xperx-partner-sdk/src packages/xperx-partner-sdk/src
COPY xperx/packages/xperx-partner-sdk/tsconfig.json packages/xperx-partner-sdk/
COPY xperx/packages/castar-sdk/src packages/castar-sdk/src
COPY xperx/packages/castar-sdk/tsconfig.json packages/castar-sdk/
COPY xperx/packages/berkshire-demo packages/berkshire-demo
WORKDIR /app/packages/berkshire-demo
RUN bun run build

FROM nginx:alpine
COPY --from=build /app/packages/berkshire-demo/dist /usr/share/nginx/html
COPY xperx/packages/berkshire-demo/nginx.conf /etc/nginx/templates/default.conf.template
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
