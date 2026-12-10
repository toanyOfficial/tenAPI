// Header aliases confirmed against the pinned existing importer.
export const cardAliases: Record<string, string[]> = {
  transaction_type: ['구분', '거래구분', '승인구분', '매출구분', '취소구분'],
  transaction_date: ['거래일자', '승인일자', '매출일자', '이용일자'],
  transaction_time: ['거래시간', '승인시간', '이용시간'],
  card_company: ['카드사', '카드회사', '매입사', '발급사'],
  card_number: ['카드번호', '카드 No', '카드NO', '카드 no'],
  approval_no: ['승인번호', '승인No', '승인NO', '승인 no'],
  approval_amount: ['승인금액', '매출금액', '이용금액', '결제금액', '합계금액'],
};

export const taxAliases: Record<string, string[]> = {
  approval_no: ['승인번호', '전자세금계산서 승인번호', '국세청승인번호'],
  write_date: ['작성일자', '작성일', '작성일시'],
  issue_date: ['발급일자', '발급일', '발행일자'],
  item_date: ['품목일자', '공급일자', '거래일자', '일자'],
  total_amount: ['합계금액', '총금액', '총액', '공급가액+세액', '공급대가'],
  supplier_biz_no: ['공급자 사업자등록번호', '공급자등록번호', '공급자 사업자번호'],
  supplier_company_name: ['공급자 상호', '공급자상호', '공급자 업체명', '공급자 회사명'],
  supplier_ceo_name: ['공급자 대표자명', '공급자대표자', '공급자 대표자'],
  customer_biz_no: ['공급받는자 사업자등록번호', '공급받는자등록번호', '공급받는자 사업자번호'],
  customer_company_name: [
    '공급받는자 상호',
    '공급받는자상호',
    '공급받는자 업체명',
    '공급받는자 회사명',
  ],
  customer_ceo_name: ['공급받는자 대표자명', '공급받는자대표자', '공급받는자 대표자'],
  remark: ['비고', '적요', '메모', '품목명', '비고1'],
};

export const cashReceiptAliases: Record<string, string[]> = {
  invoice_category: ['발행구분'],
  sale_datetime: ['매출일시'],
  supply_amount: ['공급가액'],
  tax_amount: ['부가세'],
  service_fee: ['봉사료'],
  total_amount: ['총금액'],
  approval_no: ['승인번호'],
  identity_last4: ['신분확인뒷4자리'],
  issue_type: ['거래구분'],
  receipt_claim_type: ['용도구분'],
  remark: ['비고'],
};
