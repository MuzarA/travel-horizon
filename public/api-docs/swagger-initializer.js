// Swagger UI for the Travel Horizon API. The spec lives in /docs/openapi.json (also /docs/openapi.yaml).
window.onload = function () {
  window.ui = SwaggerUIBundle({
    url: '/docs/openapi.json',
    dom_id: '#swagger-ui',
    deepLinking: true,
    presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset],
    plugins: [SwaggerUIBundle.plugins.DownloadUrl],
    layout: 'StandaloneLayout',
    tryItOutEnabled: false,
    displayRequestDuration: true,
    persistAuthorization: false,
    withCredentials: true          // cookies (th_admin / th_user) go with "Try it out" requests
  });
};
