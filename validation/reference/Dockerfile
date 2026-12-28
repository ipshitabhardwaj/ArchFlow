FROM node:22.12-alpine
WORKDIR /srv
COPY package.json ./
RUN npm install --omit=dev
COPY app.mjs ./
USER node
CMD ["node", "app.mjs"]
