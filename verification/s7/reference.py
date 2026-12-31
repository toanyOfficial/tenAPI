"""DB222 SQL and datetime oracle. Only the disposable MySQL fixture is accessible."""
import json
import sys
from datetime import timezone
from zoneinfo import ZoneInfo

import mysql.connector

config = json.load(sys.stdin)
connection = mysql.connector.connect(host="127.0.0.1", port=config["port"],
                                     user="legacy_sms", password=config["password"],
                                     database="internal_fixture", connection_timeout=5)
with connection, connection.cursor(dictionary=True, buffered=True) as cursor:
    results = []
    for case in config["cases"]:
        cursor.execute("""
            SELECT id, phone, address, order_date, title
            FROM dandorak_order_header
            WHERE date_format(order_date, '%Y%m%d') = %s
            """ + ("ORDER BY id DESC LIMIT 1" if case["testMode"] else ""),
                       (case["storedDate"].replace("-", ""),))
        headers = cursor.fetchall()
        orders = []
        for header in headers:
            cursor.execute("""
                SELECT A.header_id, B.name, A.quantity
                FROM dandorak_order_detail A INNER JOIN dandorak_item B
                ON A.item_id = B.id INNER JOIN dandorak_item_position C
                ON B.id = C.item_id INNER JOIN dandorak_category D
                ON C.category_id = D.id
                WHERE A.header_id = %s AND D.id IN (1,2,3,4,5,6,7,8,9)
                ORDER BY header_id
            """, (header["id"],))
            stamp = header["order_date"]
            header["order_date"] = stamp.isoformat(" ")
            display = stamp.replace(tzinfo=timezone.utc).astimezone(
                ZoneInfo("Asia/Seoul")).strftime("%m월 %d일 %H시 %M분")
            orders.append(dict(header=header, details=cursor.fetchall(), display=display))
        results.append(orders)
    print(json.dumps(results))
