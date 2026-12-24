import io, unittest, urllib.error
from email.message import Message
from unittest.mock import patch
from nayla_preflight_client import request, DiagnosticHTTPError, CLIENT_USER_AGENT
class Tests(unittest.TestCase):
    def test_access_denial_safe_and_not_retried(self):
        headers=Message();headers['CF-Ray']='a123456789abcdef-UIO'
        err=urllib.error.HTTPError('https://diag-piloto.ajnliq128.com/status',403,'Forbidden',headers,io.BytesIO(b'secret-body'))
        with patch('urllib.request.build_opener') as opener:
            opener.return_value.open.side_effect=err
            with self.assertRaises(DiagnosticHTTPError) as e:
                request('https://diag-piloto.ajnliq128.com','lease1234',b'a'*32,'secret-id','secret-token','/status')
            self.assertEqual(opener.return_value.open.call_count,1)
            self.assertEqual(opener.return_value.open.call_args.args[0].get_header('User-agent'),CLIENT_USER_AGENT)
            self.assertNotIn('Mozilla',CLIENT_USER_AGENT)
            self.assertEqual(e.exception.stage,'upstream_unconfirmed')
            self.assertFalse(e.exception.retryable)
            self.assertNotIn('secret',str(e.exception))
            self.assertIn('a123456789abcdef-UIO',str(e.exception))
    def test_guest_rejection(self):
        self.assertEqual(DiagnosticHTTPError(401,'malformed-secret',True).stage,'guest')
        self.assertIsNone(DiagnosticHTTPError(401,'malformed-secret',True).ray)
    def test_temporary_origin_error(self):
        self.assertTrue(DiagnosticHTTPError(502).retryable)
if __name__=='__main__':unittest.main()
