# Pedidos de tienda 3LD

La bandeja **Pedidos tienda** abre en **Pagados sin atender**. La campana muestra esos mismos pedidos. En la ficha se pueden consultar los datos ingresados durante la compra, el envío y la referencia del pago. **Marcar como atendido** retira el aviso sin cambiar el estado de producción, el pago ni el stock.

En **Ventas del local**, el filtro **Local e histórico** incluye POS, carga manual y registros anteriores con origen sin confirmar. Los números históricos WEB- se reconocen como pedidos de tienda. Las compras que aún esperan acreditación y los pagos rechazados aparecen en **Otros estados de pago**.

## Despliegue y correo

- La API crea la tabla auxiliar pedido_origen cuando la necesita. Guarda origen, contacto y entrega del checkout, atención, intentos de correo y errores pendientes de inventario.
- El sistema intenta avisar al taller cuando Mercado Pago acredita un pago. El remitente predeterminado es ventas@3ld.com.ar y el destino es 3lddidacticos@gmail.com. Se pueden configurar mediante pedido_alertas.remitente y pedido_alertas.destino en backend/config/config.local.php, o con las variables PEDIDOS_ALERTAS_REMITENTE y PEDIDOS_ALERTAS_DESTINO.
- Al abrir la tienda o consultar la campana, el sistema vuelve a intentar los correos que ya vencieron. Para procesar reintentos incluso sin visitas y resolver registros de inventario pendientes, programar en el hosting un único trabajo cada cinco minutos que ejecute el siguiente comando con la ruta real del sitio. El script sólo funciona por CLI. Procesa avisos cuyo plazo de reintento venció y actualizaciones de inventario pendientes.

      php /ruta/real/public_html/backend/bin/avisos-pedidos-tienda.php

- La ficha indica si PHP aceptó el correo o si sigue en cola. La recepción efectiva se comprueba en la casilla del taller.

## Prueba local

Usar un MariaDB descartable en el puerto indicado por PEDIDOS_TEST_PORT y ejecutar php backend/tests/pedidos-tienda.php. La prueba crea datos en la base pedidos_tienda_test y simula Mercado Pago y el servicio de correo.
