#import <Foundation/Foundation.h>
#import <WebKit/WebKit.h>

NS_ASSUME_NONNULL_BEGIN

// Host supplies secrets from its native secure store only after explicit
// authorization. Required keys: tunnelID, runtimeKey, allowedTools.
// For HTTP mode only: localURL (fixed loopback endpoint).
// Optional keys: organizationID, localToken.
// The resolver must only return profiles authorized for this exact user and
// the native app's chosen Local MCP server. Never source this dictionary from JS.
typedef NSDictionary<NSString *, id> * _Nullable (^MKProfileResolver)(NSString *profile);
typedef BOOL (^MKTrustCheck)(WKScriptMessage *message);
// Invoked on the main thread. Check current consent, foreground and exact
// trusted page origin on every request before calling the local dispatcher.
// Completion is called once with the existing MCP response or nil.
typedef void (^MKLocalDispatcher)(NSDictionary<NSString *, id> *request,
                                   void (^completion)(NSDictionary<NSString *, id> * _Nullable response));

API_AVAILABLE(ios(14.0))
@interface MKTunnelBridge : NSObject <WKScriptMessageHandlerWithReply>
- (instancetype)initWithProfileResolver:(MKProfileResolver)resolver
                             trustCheck:(MKTrustCheck)trustCheck;
- (instancetype)initWithProfileResolver:(MKProfileResolver)resolver
                             trustCheck:(MKTrustCheck)trustCheck
                        localDispatcher:(nullable MKLocalDispatcher)dispatcher NS_DESIGNATED_INITIALIZER;
- (instancetype)init NS_UNAVAILABLE;
- (void)stop; // host lifecycle/consent revocation; non-blocking
@end

NS_ASSUME_NONNULL_END
