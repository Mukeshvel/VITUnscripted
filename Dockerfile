FROM node:24-alpine
WORKDIR /app
COPY --chown=node:node package.json server.mjs domain.mjs providers.mjs ./
COPY --chown=node:node public ./public
RUN mkdir data && chown node:node data
USER node
ENV PORT=3000 DATA_DIR=/app/data DEMO_MODE=false
EXPOSE 3000
CMD ["node","server.mjs"]
