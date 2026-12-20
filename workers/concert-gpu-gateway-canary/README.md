# Ensayo del acceso privado sin comprar dominio

Este comprobador no se despliega automáticamente ni concede acceso a un escritorio. El editor conserva su URL de siempre. Para una prueba aislada: usar el subdominio workers.dev que ya existe, proteger solo este Worker con Cloudflare Access y una política para el correo exacto del operador, y enlazar un único servicio privado con Workers VPC. Cloudflare Access aún no está activo en la cuenta; no habilitar protección global para otros Workers. No registrar un dominio ni subir secretos al repo.

1. Probar con un origen desechable sin GPU, sin archivos ni cuentas: solo responde HEAD /healthz con 204 y x-ajn-canary: vpc-only. Enlazar únicamente el puerto de ese servicio; no dar acceso a toda una red ni abrir un puerto público.
2. Comprobar desde Internet que un navegador sin sesión y una cuenta diferente no llegan al origen, y que la cuenta del operador recibe 204 con el túnel activo. Con el origen apagado la prueba debe fallar.
3. La prueba HTTP no confirma WebSockets: con un mock inocuo verificar ida/vuelta desde navegador móvil a través del mismo enlace antes de conectar un escritorio. Descartar esta vía si WebSockets, cierre o reconexión no se comportan de manera segura.
4. Aún no habilitar el alquiler. Tras la prueba del escritorio, hacer una prueba de extinción y verificar en Vast la eliminación de la instancia exacta. El botón debe permanecer cerrado si falla cualquiera de las verificaciones.

Documentación: [Access para Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) y [Workers VPC](https://developers.cloudflare.com/workers-vpc/get-started/).
