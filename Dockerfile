# Container do app para o Google Cloud Run (Next.js standalone). A Vercel não usa este arquivo.
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_VAPID_PUBLIC_KEY
ARG NEXT_PUBLIC_FAMILY_LIST_ID
ARG NEXT_PUBLIC_FAMILY_LIST_TITLE
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY \
    NEXT_PUBLIC_VAPID_PUBLIC_KEY=$NEXT_PUBLIC_VAPID_PUBLIC_KEY \
    NEXT_PUBLIC_FAMILY_LIST_ID=$NEXT_PUBLIC_FAMILY_LIST_ID \
    NEXT_PUBLIC_FAMILY_LIST_TITLE=$NEXT_PUBLIC_FAMILY_LIST_TITLE \
    NEXT_OUTPUT=standalone NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:24-slim AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=8080 HOSTNAME=0.0.0.0
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
EXPOSE 8080
# Segredos chegam num arquivo só (Secret Manager montado em /secrets/app.env).
CMD ["node", "--env-file-if-exists=/secrets/app.env", "server.js"]
