FROM mcr.microsoft.com/dotnet/sdk:10.0.404-noble AS build
WORKDIR /src

COPY Directory.Build.props ./
COPY Nexus.Domain/Nexus.Domain.csproj Nexus.Domain/
COPY Nexus.Application/Nexus.Application.csproj Nexus.Application/
COPY Nexus.Infrastructure/Nexus.Infrastructure.csproj Nexus.Infrastructure/
COPY Nexus.Api/Nexus.Api.csproj Nexus.Api/

RUN dotnet restore Nexus.Api/Nexus.Api.csproj

COPY Nexus.Domain/ Nexus.Domain/
COPY Nexus.Application/ Nexus.Application/
COPY Nexus.Infrastructure/ Nexus.Infrastructure/
COPY Nexus.Api/ Nexus.Api/

RUN dotnet publish Nexus.Api/Nexus.Api.csproj -c Release -o /app/publish --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0.15-noble AS runtime
WORKDIR /app

ENV ASPNETCORE_URLS=http://+:5168 \
    NEXUS_DATA_PROTECTION_KEYS_PATH=/app/data/keys
EXPOSE 5168

COPY --from=build /app/publish ./
RUN mkdir -p /app/data/documents /app/data/keys /app/data/demo-keys \
    && chown -R app:app /app/data

USER app

ENTRYPOINT ["dotnet", "Nexus.Api.dll"]
