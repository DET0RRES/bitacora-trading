# Bitácora Trading

Diario de trading de escritorio para registrar operaciones, revisar su ejecución y analizar el rendimiento de cada cuenta. Funciona sin conexión. Los perfiles, operaciones, notas, retiradas, fases, imágenes y grabaciones se guardan en SQLite en tu ordenador.

- Calendario con resultados diarios, miniaturas y operaciones que se pueden mover entre fechas.
- Notas del día y de cada operación, capturas y grabaciones de voz con forma de onda.
- Historial, curva de saldo, estadísticas de rendimiento, drawdown y consistencia configurable por cuenta.
- Perfiles locales, varias cuentas por perfil y copias de seguridad completas.

**[Descargas para Windows y macOS](https://github.com/DET0RRES/bitacora-trading/releases/latest)** · [Todas las versiones](https://github.com/DET0RRES/bitacora-trading/releases) · [Historial de cambios](CHANGELOG.md)

## Probar en Windows 11

1. Abre `Bitacora-Trading-Setup.exe` para probar la versión empaquetada.
2. Crea un perfil local con un PIN o contraseña y luego una cuenta de trading con nombre, capital y moneda.
3. En **Calendario**, pulsa cualquier casilla para abrir una nueva operación con esa fecha. El icono de cuaderno abre el detalle. Ahí puedes escribir una nota o usar **Registrar movimiento** para elegir una retirada o una fase superada. Pulsa **Guardar cambios del día** para conservar la nota. Cada operación muestra su primera captura y se puede arrastrar a otra fecha.
4. En **Ajustes → Micrófono**, detecta las entradas, elige el dispositivo y comprueba el nivel. En el formulario, puedes seleccionar, arrastrar o pegar imágenes. Graba, detén y guarda para conservar el audio y su gráfica de nivel.
5. Usa **Historial** para revisar las operaciones agrupadas por fecha de cierre. Cada fecha incluye su nota o audio cuando están guardados. **Ver más** despliega el contenido de cada operación. En **Ajustes → Campos de la operación**, desmarca **Tipo de orden** para ocultar el selector del formulario y su gráfica en Estadísticas.

La versión de prueba de Windows se distribuye sin firma digital. Los perfiles se abren con PIN o contraseña. La base de datos y las copias de seguridad se guardan como archivos locales sin cifrado.

## Probar en macOS Apple Silicon

Descarga `Bitacora-Trading-macOS-arm64.dmg` desde [GitHub Releases](https://github.com/DET0RRES/bitacora-trading/releases/latest), abre la imagen de disco y arrastra Bitácora Trading a **Aplicaciones**. La compilación es para Apple Silicon (incluido M4), con firma ad hoc y sin notarización de Apple. macOS puede pedir autorización para abrirla. [Información de Apple sobre estas comprobaciones](https://support.apple.com/es-es/102445)

## Ver cambios durante el desarrollo

En Windows, abre `Abrir-desarrollo.cmd` desde el proyecto. Funciona con Node.js 24 LTS y prepara las dependencias si faltan. También se puede iniciar desde una terminal en la carpeta del proyecto.

```sh
npm ci
npm run runtime
npm start
```

Las descargas solo son necesarias al preparar las dependencias. Webpack sirve la interfaz de desarrollo en la propia máquina y actualiza la ventana al cambiar la interfaz. Para cambios del proceso principal o de la configuración, cierra la ventana y vuelve a abrir el lanzador. La base de datos de desarrollo es independiente de la instalación de uso habitual.

```sh
npm run check
npm test
```

## Generar instaladores

Ejecuta el comando de la plataforma en una máquina de esa plataforma.

```sh
# Windows 11 x64
npm run make -- --arch=x64

# macOS Apple Silicon, incluido M4
npm run make -- --arch=arm64
```

Los instaladores se guardan en `out/make`. Para compilar el DMG en GitHub, abre **Compilar macOS Apple Silicon** en Actions, selecciona la rama `main` e indica la etiqueta de la versión, como `v0.2.1`, en `release_tag`. El flujo compila el código de esa etiqueta y verifica el DMG, la arquitectura, la firma del paquete y el funcionamiento de SQLite.

El código se mantiene en `main`. Cada versión nueva lleva una etiqueta `vX.Y.Z`, una entrada en el historial de cambios y una publicación en GitHub Releases con los instaladores verificados. Las publicaciones históricas de las versiones 0.1.0 y 0.1.1 conservan sus instaladores originales; los ZIP de código de esas etiquetas contienen las fichas de archivo.

## Resultados y copias

El resultado de cada día es la suma de las operaciones. Con el margen inicial de BE del 0,05 %, una cuenta de 100.000 clasifica automáticamente entre −50 y +50 como BE. Ajusta el margen por cuenta en **Ajustes** y cambia una etiqueta individual en el detalle del día.

El resultado trimestral empieza con los últimos tres meses y permite elegir seis meses o un año. Las barras de ese panel agrupan el resultado por mes dentro del intervalo seleccionado.

Una retirada se resta del saldo a partir de su fecha. Una fase superada devuelve el saldo al capital inicial al cierre del día, después de las operaciones y retiradas de esa fecha. El resultado de la nueva fase empieza en cero al día siguiente. Las operaciones y retiradas anteriores siguen en el diario y las sumas semanales, mensuales y de largo plazo incluyen todas las operaciones de su intervalo.

El drawdown mide caídas entre máximos y mínimos del resultado realizado. El diario calcula la caída dentro de cada jornada y la mayor caída acumulada. Con la regla de consistencia activada en **Ajustes → Cuentas de trading**, se compara el mejor día con el beneficio neto del período. El período empieza al día siguiente de la retirada o fase superada más reciente, o desde el inicio de la cuenta si aún no hay movimientos. El radar de rendimiento normaliza sus cinco ejes a 0–100 y muestra los valores originales al lado.

En **Ajustes → Copias y sesión** puedes exportar y restaurar una copia de todos los perfiles y adjuntos. Restaurar solicita confirmación, crea una copia local de recuperación y sustituye el diario por el contenido de la copia elegida.
