# Assurance Studio y Deployment Studio en SmaCly

Las dos vistas se abren desde **SmaC Studios** en el editor de bloques. Reciben una copia del Solidity generado en la pestaña nueva. Los cambios en esa copia no alteran el workspace Blockly. Ambas rutas y el endpoint de análisis requieren la sesión autenticada que ya exige SmaCly.

## Assurance

`POST /api/assurance/analyze` ejecuta el mismo `assurance-core-runtime.zip` que empaqueta el complemento Eclipse. El servicio verifica su SHA-256, lo extrae en un directorio temporal acotado y compila el contrato con `solc`. El informe incluye evidencia por posición, traducciones, guía y planes de revisión. No aplica cambios sobre el workspace ni presenta los planes como correcciones verificadas. Los nuevos avisos de la revisión de Ressi et al. están descritos en `assurance-core/REVISION_RESSI_2026.md` del repositorio de Eclipse.

Se requiere Node 20 o posterior. `smac.assurance.node` permite elegir el ejecutable; por defecto es `node`. Assurance comparte `compilador.solc.ruta` con el compilador de SmaCly. La aplicación existente ya configura esa ruta en `application.properties`; al desplegarla en otro equipo debe apuntar al `solc` suministrado con la distribución. El ZIP del motor va dentro del JAR de Spring, pero los ejecutables Node y `solc` son procesos del servidor y deben estar presentes o configurados en el servidor.

El endpoint acepta un archivo Solidity lógico por petición. La compilación de imports requiere ampliar la petición y la lista `sources` del compilador, por lo que un contrato que importe otros archivos puede quedar sin AST hasta implementar esa ruta. En ese caso debe revisarse el diagnóstico del compilador; no se toma un análisis léxico parcial por una compilación correcta.

## Despliegue

Deployment Studio compila mediante el endpoint ya existente `/api/compilarSolidity`, muestra los contratos con bytecode de creación, construye los argumentos del constructor con el codificador ABI compartido con el desplegador Eclipse y pide una confirmación explícita. La red se elige en la cartera del navegador. Antes de solicitar `eth_sendTransaction`, consulta cuenta y cadena actuales, estima gas y rechaza bytecode no enlazado, argumentos inválidos y valor enviado a un constructor no payable. El recibo determina si el despliegue fue confirmado y proporciona la dirección. El servidor no recibe claves privadas ni envía transacciones.

No se deduce equivalencia funcional de una compilación ni de un hallazgo. La corrección de un contrato generado por Blockly debe hacerse en el modelo de origen y volver a compilarse y analizarse.
