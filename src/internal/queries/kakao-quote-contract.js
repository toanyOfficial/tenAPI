class QuoteWorkflowError extends Error {
  constructor(code, status = 400, reason) {
    super(code);
    this.code = code;
    this.status = status;
    this.reason = reason;
  }
  code;
  status;
  reason;
}

export { QuoteWorkflowError };
