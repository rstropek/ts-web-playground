# .NET runtime and compiler for the C# playground
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS csharp-runner
WORKDIR /runner
COPY csharp/runner .
# nginx serves the .gz files, it has no Brotli support
RUN dotnet publish Runner -c Release -o publish && find publish -name "*.br" -delete

FROM node:lts AS build
WORKDIR /app-build
COPY package*.json ./
RUN npm install
COPY . .
COPY --from=csharp-runner /runner/publish/wwwroot csharp/public/runner
RUN npm run build && npm run build:csharp

FROM nginx:alpine
COPY --from=build /app-build/dist /usr/share/nginx/html/playground
COPY nginx.conf /etc/nginx/conf.d/default.conf
