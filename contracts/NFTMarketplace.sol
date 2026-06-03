// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title NFTMarketplace
/// @notice Minimal ERC-721 marketplace. The NFT stays in the seller's wallet
///         (the marketplace only needs setApprovalForAll). On purchase the token
///         is pulled from the seller and the sale price is credited to the seller's
///         withdrawable balance (pull-payment pattern).
/// @dev    ABI matches src/config.js: listItem, buy, cancel, updatePrice,
///         withdrawProceeds, getListing, nextListingId.
contract NFTMarketplace is ReentrancyGuard {
    struct Listing {
        address seller;
        address nft;
        uint256 tokenId;
        uint256 price;   // in wei
        bool active;
    }

    // Listing IDs start at 1; id 0 is reserved as "none".
    uint256 public nextListingId = 1;

    mapping(uint256 => Listing) private _listings;     // id => listing
    mapping(address => uint256) public proceeds;        // seller => withdrawable wei

    event Listed(uint256 indexed id, address indexed seller, address indexed nft, uint256 tokenId, uint256 price);
    event Bought(uint256 indexed id, address indexed buyer, uint256 price);
    event Cancelled(uint256 indexed id);
    event PriceUpdated(uint256 indexed id, uint256 newPrice);
    event ProceedsWithdrawn(address indexed seller, uint256 amount);

    /// @notice List an NFT you own for a fixed price.
    /// @dev Caller must own the token and have approved this contract
    ///      (setApprovalForAll or approve) beforehand.
    function listItem(address nft, uint256 tokenId, uint256 price) external returns (uint256) {
        require(price > 0, "price must be > 0");
        require(IERC721(nft).ownerOf(tokenId) == msg.sender, "not token owner");
        require(
            IERC721(nft).isApprovedForAll(msg.sender, address(this)) ||
            IERC721(nft).getApproved(tokenId) == address(this),
            "marketplace not approved"
        );

        uint256 id = nextListingId;
        nextListingId += 1;

        _listings[id] = Listing({
            seller: msg.sender,
            nft: nft,
            tokenId: tokenId,
            price: price,
            active: true
        });

        emit Listed(id, msg.sender, nft, tokenId, price);
        return id;
    }

    /// @notice Buy an active listing. Send exactly the listing price as msg.value.
    function buy(uint256 id) external payable nonReentrant {
        Listing storage L = _listings[id];
        require(L.active, "listing inactive");
        require(msg.value == L.price, "wrong ETH amount");

        L.active = false;                  // effects before interaction
        proceeds[L.seller] += msg.value;   // credit seller (pull payment)

        IERC721(L.nft).safeTransferFrom(L.seller, msg.sender, L.tokenId);
        emit Bought(id, msg.sender, msg.value);
    }

    /// @notice Cancel your own active listing.
    function cancel(uint256 id) external {
        Listing storage L = _listings[id];
        require(L.active, "listing inactive");
        require(L.seller == msg.sender, "not seller");
        L.active = false;
        emit Cancelled(id);
    }

    /// @notice Update the price of your own active listing.
    function updatePrice(uint256 id, uint256 newPrice) external {
        require(newPrice > 0, "price must be > 0");
        Listing storage L = _listings[id];
        require(L.active, "listing inactive");
        require(L.seller == msg.sender, "not seller");
        L.price = newPrice;
        emit PriceUpdated(id, newPrice);
    }

    /// @notice Withdraw the ETH you have earned from sales.
    function withdrawProceeds() external nonReentrant {
        uint256 amount = proceeds[msg.sender];
        require(amount > 0, "no proceeds");
        proceeds[msg.sender] = 0;
        (bool ok, ) = payable(msg.sender).call{value: amount}("");
        require(ok, "transfer failed");
        emit ProceedsWithdrawn(msg.sender, amount);
    }

    /// @notice Read a listing by id.
    function getListing(uint256 id) external view returns (Listing memory) {
        return _listings[id];
    }
}
