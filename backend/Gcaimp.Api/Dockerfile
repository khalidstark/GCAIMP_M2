FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src

COPY Gcaimp.Api/Gcaimp.Api.csproj Gcaimp.Api/
RUN dotnet restore Gcaimp.Api/Gcaimp.Api.csproj

COPY Gcaimp.Api/ Gcaimp.Api/
RUN dotnet publish Gcaimp.Api/Gcaimp.Api.csproj -c Release --no-restore -o /app/publish /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=build /app/publish .

RUN mkdir -p /app/wwwroot/uploads /home/app/.aspnet/DataProtection-Keys \
    && chown -R app:app /app/wwwroot /home/app/.aspnet

USER app
ENV ASPNETCORE_URLS=http://+:8080
EXPOSE 8080

ENTRYPOINT ["dotnet", "Gcaimp.Api.dll"]
